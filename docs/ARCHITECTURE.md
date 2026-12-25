# CUTCRAFT AI — Architecture & Implementation Plan

## 1. Architecture Overview

CUTCRAFT AI is structured as a TypeScript monorepo with strict separation between:
- **Core domain contracts (`packages/shared`)**: Single source of truth for Zod schemas, operation contracts, API responses, and Socket.IO event payloads.
- **Timeline engine (`packages/timeline-engine`)**: Pure, framework-agnostic NLE engine that executes validated timeline operations, maintains strict source-vs-timeline timestamp separation, and generates deterministic inverse operations for Undo/Redo and AI batch rollbacks.
- **API service (`apps/api`)**: Stateless Express REST API enforcing JWT auth, ownership checks, revision checks, and Zod request validation, paired with an authenticated Socket.IO gateway using project-specific rooms.
- **Background worker service (`apps/worker`)**: Independent BullMQ worker processes consuming six queues (`MEDIA_INGESTION`, `PROXY_GENERATION`, `TRANSCRIPTION`, `SCENE_ANALYSIS`, `AI_ANALYSIS`, `VIDEO_RENDERING`).
- **Web client (`apps/web`)**: React + Vite + Tailwind + Zustand studio UI featuring a dark-mode 5-area NLE layout.
- **Optional Python CV service (`services/cv-analyzer`)**: Added in Phase 5+ for PySceneDetect, face detection, and active-speaker tracking without blocking core editing when unavailable.

## 2. Folder Structure

```text
CUTCRAFT AI/
├── apps/
│   ├── api/                 # Express REST API, Socket.IO, Mongoose models
│   ├── web/                 # React + Vite + Tailwind + Zustand studio app
│   └── worker/              # BullMQ workers (media, AI, FFmpeg render)
├── packages/
│   ├── shared/              # Zod schemas, TS types, event & operation contracts
│   └── timeline-engine/     # Reusable multi-track NLE engine + unit tests
├── docs/
│   └── ARCHITECTURE.md
├── docker-compose.yml       # MongoDB, Redis, MinIO (S3-compatible)
├── tsconfig.base.json
├── .env.example
└── package.json
```

## 3. Initial Database Schemas (MongoDB / Mongoose)

All large binaries reside in S3-compatible object storage; MongoDB stores only metadata, keys, and references.

- **Users**: `email` (unique index), `name`, `passwordHash`, `role`, `createdAt`, `updatedAt`.
- **Projects**: `ownerId` (indexed), `name`, `description`, `resolution { width, height }`, `frameRate`, `aspectRatio`, `activeSequenceId`, `revision` (optimistic locking), `status`, `thumbnailKey`, timestamps.
- **Assets**: `ownerId`, `projectId` (indexed), `type` (video/audio/image), `originalFilename`, `storageKey`, `proxyKey`, `thumbnailKeys`, `waveformKey`, `mimeType`, `fileSizeBytes`, `metadata { duration, width, height, frameRate, videoCodec, audioCodec, hasAudio, hasVideo }`, `processingStatus`, `processingError`, timestamps.
- **Sequences**: `projectId` (indexed), `name`, `aspectRatio`, `resolution`, `frameRate`, `duration`, `isPrimary`, timestamps.
- **Tracks**: `projectId`, `sequenceId` (indexed), `type` (video/audio/caption/image/overlay), `name`, `order`, `muted`, `locked`, `visible`, `volume`.
- **Clips**: `projectId`, `sequenceId`, `trackId` (indexed), `assetId`, `label`, `timelineStart`, `timelineEnd`, `sourceStart`, `sourceEnd`, `playbackSpeed`, `volume`, `muted`, `enabled`, `transform`, `effects[]`, `keyframes[]`, `transitionIn`, `transitionOut`, `captionData`.
- **Transcripts**: `projectId`, `assetId` (indexed), `language`, `provider`, `status`, `segments[] { id, speakerId, start, end, text, words[] }`.
- **Scenes**: `projectId`, `assetId` (indexed), `start`, `end`, `thumbnailKey`, `description`, `tags[]`, `transcriptText`.
- **Speakers**: `projectId`, `assetId` (indexed), `label`, `name`, `color`.
- **EditOperations**: `projectId` (indexed), `sequenceId`, `actorType` (user/ai), `actorId`, `aiPlanId`, `operationType`, `payload`, `inversePayload`, `previousRevision`, `newRevision`, `reversible`, `createdAt`.
- **ProjectVersions**: `projectId` (indexed), `revision`, `label`, `description`, `createdBy`, `snapshot` (serialized timeline state), `createdAt`.
- **AISessions**: `projectId` (indexed), `userId`, `prompt`, `status`, `baseRevision`, `planOperations[]`, `summary`, `provider`, `error`, timestamps.
- **RenderJobs**: `projectId` (indexed), `sequenceId`, `userId`, `status`, `progress`, `settings { format, codec, resolution, frameRate }`, `outputKey`, `error`, `bullJobId`, timestamps.

## 4. Critical Technical Decisions

1. **Strict Source vs. Timeline Coordinates**: Every clip stores both `sourceStart/sourceEnd` (in original asset seconds) and `timelineStart/timelineEnd` (on sequence timeline seconds) plus `playbackSpeed`. Speed invariant: `(sourceEnd - sourceStart) / playbackSpeed ≈ (timelineEnd - timelineStart)`.
2. **Command Pattern + Optimistic Revision Locking**: Both user edits and AI agent edits emit validated `EditOperation` objects checked against `project.revision`. Every operation produces an inverse operation for undo/redo and atomic batch rollback.
3. **LLM Isolation**: The AI agent never touches MongoDB, shells, or FFmpeg directly. It outputs structured operations validated by Zod and the timeline engine before user approval and execution.
4. **Proxy vs. Original Media**: Browser editing previews use lightweight proxies; final FFmpeg renders read original high-res assets from object storage.
5. **Queue Isolation**: Long-running tasks run in BullMQ workers across dedicated queues with retries, concurrency limits, and Socket.IO progress updates.
6. **Honest Provider Interfaces**: AI/transcription/stock providers are abstracted behind interfaces. If API keys are absent, the server reports `provider_not_configured` instead of faking results.

## 5. Phased Implementation Plan

- **Phase 1 (Current)**: Monorepo, shared Zod contracts, timeline engine core + tests, Mongoose schemas, JWT auth, Project CRUD, Socket.IO gateway, worker scaffold, dark-theme frontend shell & dashboard.
- **Phase 2**: S3-compatible multipart presigned uploads, FFprobe metadata worker, thumbnail/waveform/proxy generation, Media Library UI.
- **Phase 3**: Interactive multi-track timeline workspace, drag/drop, snapping, waveforms, HTML5 preview sync, undo/redo, autosave.
- **Phase 4**: Timeline-to-FFmpeg filter graph compiler, async BullMQ rendering, live Socket.IO progress, Recent Exports UI.
- **Phase 5**: Provider-agnostic transcription, transcript-based editing, scene detection, AI edit planning & approval preview panel.
- **Phase 6**: B-roll suggestions, animated captions + SRT/VTT export, silence removal, highlight scoring & AI Shorts Studio.
- **Phase 7**: Full version history restore UI, worker hardening, integration/E2E tests, Dockerfiles & production docs.
