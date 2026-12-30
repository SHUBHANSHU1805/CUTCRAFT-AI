# CUTCRAFT AI — Phase 5.1 Stability & Security Audit

## Summary

Baseline audit conducted across `packages/shared`, `packages/timeline-engine`, `apps/api`, `apps/worker`, `apps/web`, and `docker-compose.yml`. Every defect below was confirmed directly in the source code before remediation.

## Findings & Remediations

| # | Severity | Issue | Affected Files | Root Cause | Fix |
|---|----------|-------|----------------|------------|-----|
| 1 | Critical | Missing cross-user asset ownership validation | `timeline.routes.ts`, `ai.routes.ts`, `render.routes.ts`, `videoRendering.ts` | Client-supplied `assetId` accepted without verifying existence, ownership, processing state, or duration bounds; worker queried assets without `ownerId`. | Centralized `authorizeTimelineAssets()` service in API applied to saves, ops, AI execute, and render creation; worker re-checks `ownerId` against snapshot owner. |
| 2 | Critical | Non-atomic timeline persistence & lost updates | `timeline.routes.ts`, `ai.routes.ts`, `Project.ts` | Separate `deleteMany` + `insertMany` + `project.save()` risk partial writes and race conditions; local Docker MongoDB is standalone (no replica set). | Centralized `timelinePersistence.ts` using immutable revisioned snapshots (`ProjectVersion`) + atomic CAS on `Project` (`revision: baseRevision` → `revision + 1`). Compatible with standalone MongoDB. |
| 3 | High | Incomplete timeline & speed invariant validation | `packages/timeline-engine/src/operations.ts` | `TRIM_CLIP` / `ADD_CLIP` didn't enforce speed/duration consistency; `MOVE_CLIP` allowed cross-type mismatches; `APPLY_EFFECT` / `ADD_TRACK` dropped inverse ops. | Strengthened bounds, NaN/negative guards, track-type compatibility, duplicate ID checks, and speed/duration invariant tolerance. |
| 4 | High | Unsafe `REMOVE_SILENCE` ignoring locked tracks | `packages/timeline-engine/src/operations.ts` | Iterated over all clips without checking `track.locked`, risked `_cut_N` ID collisions, and returned empty inverse. | Rejects locked-track modifications, enforces monotonic/valid cut ranges, guarantees collision-free clip IDs, and marks snapshot reversal required. |
| 5 | High | Incomplete Undo/Redo for mixed batches | `operations.ts`, `timelineStore.ts` | `ADD_TRACK`, `APPLY_EFFECT`, and `REMOVE_SILENCE` returned `inverse: []`, leaving mixed batches partially reversed. | Complete inverse for `APPLY_EFFECT` + explicit `requiresSnapshot` flag so mixed batches atomically restore via snapshot when any op isn't purely invertible. |
| 6 | High | AI plan revision & double-execution race | `apps/api/src/routes/ai.routes.ts` | Did not verify `session.baseRevision === project.revision`, did not deduplicate `operationIndices`, and did not atomically claim session before applying. | Added atomic `findOneAndUpdate({ status: 'planned' }, { status: 'executing' })` claim, `session.baseRevision` enforcement, deduplicated index validation, and asset auth check. |
| 7 | High | Mutable live timeline reads in renderer | `render.routes.ts`, `videoRendering.ts`, `assets.routes.ts` | Worker loaded live mutable tracks/clips when starting rather than the approved revision; active render assets could be deleted mid-render. | Captured immutable `timelineSnapshot` inside `RenderJob` at creation; worker renders strictly from snapshot; asset deletion blocked (`409`) while referenced by an active render. |
| 8 | High | Incomplete active render cancellation | `render.routes.ts`, `videoRendering.ts` | Cancelling a running job updated DB but did not terminate FFmpeg; worker unconditionally overwrote terminal `cancelled` status. | Added Redis `cutcraft:render-cancel` pub/sub signal, active `ChildProcess` registry with safe kill & temp cleanup, and conditional status writes preventing overwrites. |
| 9 | Medium | Non-resumable uploads & invented ETags | `apps/web/src/lib/uploader.ts`, `assets.routes.ts` | Fallback invented `"part-N"` ETags when missing; no `localStorage` session persistence or S3 `ListParts` reconciliation on reload. | Removed fake ETag fallback, added `GET /api/v1/assets/upload/:uploadId/parts` backed by S3 `ListPartsCommand`, and persisted resumable upload sessions in `localStorage`. |

## Database Strategy Decision (Standalone MongoDB Compatible)

Local `docker-compose.yml` runs `mongo:7` as a **standalone instance**, where multi-document transactions fail (`Transaction numbers are only allowed on a replica set member or mongos`).

Instead of forcing a breaking replica-set migration, Phase 5.1 uses:
1. **Immutable Snapshot Write First**: Persist the complete validated `SequenceState` into `ProjectVersion` keyed by `(projectId, revision = baseRevision + 1)`.
2. **Atomic CAS Commit Point**: `ProjectModel.findOneAndUpdate({ _id, ownerId, revision: baseRevision }, { $set: { activeVersionRevision: nextRev, ... }, $inc: { revision: 1 } })`.
   - If another writer incremented `revision` first, the CAS returns `null` → API returns `409 REVISION_CONFLICT` and cleans up the orphaned draft snapshot.
   - Only after the CAS succeeds do we sync the materialized `Track`/`Clip` read projections.
   - `loadSequenceState` reads the committed snapshot referenced by `project.revision`, guaranteeing **zero partial timelines** even if the process crashes between CAS and projection sync.

### Rollback / Migration Notes
- New fields (`activeRevision`, `timelineSnapshot`) are additive with safe defaults; existing Phase 1–5 documents remain readable without destructive migration.
- No Docker Compose changes are required for local standalone MongoDB.
