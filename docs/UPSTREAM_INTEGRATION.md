# CUTCRAFT AI — Phase 5.2 Upstream Integration Audit

- **Reference Repository**: `https://github.com/MartinDelophy/ai-video-editor`
- **Upstream Commit Hash**: `1a42b5bf47fd5f78710979ed03891a3d2d218e38`
- **License**: MIT License (`Copyright (c) 2026 MartinDelophy`)
- **Authoritative State**: CUTCRAFT AI retains full ownership of `packages/shared`, `packages/timeline-engine`, `apps/web/src/stores/timelineStore.ts`, Express REST APIs, MongoDB, MinIO/S3, Socket.IO, AI planner, and native FFmpeg worker renderer. No second timeline state was introduced.

## Component Audit & Integration Decisions

| Upstream File | Decision | Reason / Adaptation |
|---------------|----------|---------------------|
| `src/lib/timelineSnap.js` | **Adapted (TS)** | Pure math & binary-search snapping algorithms adapted into `apps/web/src/lib/timelineSnap.ts` with typed CUTCRAFT adapter (`timelineAdapters.ts`). Zero external deps. |
| `src/lib/timelineEdgeAutoScroll.js` | **Adapted (TS)** | Edge-proximity curve (`getTimelineEdgeAutoScrollStep`) & `requestAnimationFrame` horizontal auto-scroller adapted into `apps/web/src/lib/timelineEdgeAutoScroll.ts`. |
| `src/lib/workspaceLayout.js` | **Adapted (TS)** | Viewport-aware proportional compression algorithm (compresses panels on narrow windows without overwriting saved preferences) adapted into `apps/web/src/lib/workspaceLayout.ts`. |
| `src/components/WorkspaceDividers.jsx` | **Adapted (TSX)** | Keyboard-accessible separator semantics (`tabIndex`, `Arrow*`, `Shift+Arrow`, `Home`/`End`, `Enter`/double-click reset, `aria-value*`) adapted into `ResizeHandle` inside `StudioPrimitives.tsx`. |
| `src/components/TimelineThumbnails.jsx` | **Pattern Referenced** | CUTCRAFT already uses FFmpeg 3×3 contact-sheet frame slicing (`ClipThumbnailStrip`) wired directly to MinIO presigned URLs. |
| `src/components/TimelineGain.jsx` | **Deferred (Phase 5.3)** | Requires backend gain/envelope schema beyond current flat `clip.volume`. |
| `src/components/TimelineAudioFades.jsx` | **Deferred (Phase 5.3)** | Requires FFmpeg `afade` render-graph support and clip fade-in/out schema fields. |
| `src/components/VisualClipKeyframes.jsx` | **Deferred (Phase 5.3)** | Requires keyframe interpolation evaluation inside both preview and FFmpeg renderer. |
| `src/components/CaptionOverlay.jsx` | **Deferred (Phase 5.3)** | Requires live transcript/caption track authoring pipeline (Phase 6). |
| `src/components/CaptionFindReplace.jsx` | **Deferred (Phase 5.3)** | Depends on populated caption track segments. |
| `src/components/WebMcpReview.jsx` | **Pattern Referenced** | Inspired CUTCRAFT's existing `InspectorPanel` structured edit-plan preview card with individual/batch approval, destructive warnings, and revision lock. |
| `src/components/Timeline.jsx` | **Not Copied** | Highly coupled to upstream client-only state model; copying wholesale would create a second authoritative timeline state. |
| `src/components/PreviewStage.jsx` | **Not Copied** | Highly coupled to upstream WebCodecs/canvas engine; CUTCRAFT uses its `ResizeObserver`-fitted `PreviewPlayer.tsx` backed by MinIO proxies. |

## Dependencies Added
**None.** All adapted utilities are pure TypeScript + standard Web APIs (`requestAnimationFrame`, `localStorage`, `ResizeObserver`).
