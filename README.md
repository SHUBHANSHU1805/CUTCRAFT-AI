# CUTCRAFT AI

> **Describe your vision. Watch your timeline come to life.**

CUTCRAFT AI is an AI-native non-linear video creation and editing platform where AI agents manipulate an editable multi-track timeline rather than returning a black-box MP4.

## Architecture

Monorepo managed with **npm workspaces**:

- `packages/shared` — Shared TypeScript types, Zod validation schemas, structured edit operation contracts, API envelopes, and Socket.IO events.
- `packages/timeline-engine` — Framework-agnostic multi-track NLE timeline engine (state, source↔timeline timestamp mapping, validation, operation registry, inverse operations for undo/redo).
- `apps/api` — Express + TypeScript REST API, JWT auth, Mongoose models, ownership enforcement, Socket.IO gateway.
- `apps/worker` — BullMQ background workers (media ingestion, proxy generation, transcription, scene analysis, AI analysis, FFmpeg rendering).
- `apps/web` — React + TypeScript + Vite + Tailwind CSS + Zustand dark-mode studio UI.
- `docs/ARCHITECTURE.md` — Architecture overview, phased implementation plan, folder structure, DB schemas, and critical technical decisions.

## Quick Start

### Prerequisites
- Node.js >= 20
- npm >= 10
- Docker Desktop (for MongoDB, Redis, MinIO) — or local MongoDB + Redis + MinIO instances
- **FFmpeg & FFprobe** (required for Phase 2+ media ingestion, thumbnails, waveforms, proxy generation, and rendering)
  - Windows: `winget install Gyan.FFmpeg` (then restart terminal and verify `ffmpeg -version` & `ffprobe -version`)
  - macOS: `brew install ffmpeg`
  - Linux: `sudo apt install ffmpeg`

### 1. Start infrastructure (MongoDB, Redis, MinIO)
```bash
cp .env.example .env
npm run infra:up
```
The API automatically ensures the private S3/MinIO bucket (`S3_BUCKET=cutcraft-media`) exists on startup and configures CORS for browser multipart uploads. Credentials stay exclusively on the backend (`S3_ACCESS_KEY` / `S3_SECRET_KEY`).

### 2. Install & build
```bash
npm install
npm run build
```

### 3. Run services (separate terminals)
```bash
npm run dev:api
npm run dev:worker
npm run dev:web
```

- Web UI: `http://localhost:5173`
- API Health: `http://localhost:4000/api/v1/health`
- MinIO Console: `http://localhost:9001`

### 4. Run tests
```bash
npm test
```

## Implementation Status

- **Phase 1: Foundation** — Monorepo, shared schemas, timeline engine core, MongoDB/Mongoose models, JWT auth, project CRUD, Socket.IO gateway, dark-theme frontend shell & dashboard.
- **Phase 2: Media Ingestion System** — Private S3/MinIO multipart presigned uploads, `UploadSession` TTL tracking, explicit asset state machine (`UPLOADING` → `UPLOADED` → `VALIDATING` → `PROCESSING` → `PROXY_GENERATING` → `READY` / `FAILED` / `DELETING`), BullMQ `MEDIA_INGESTION` & `PROXY_GENERATION` workers (FFprobe metadata, thumbnail, contact sheet, waveform peaks JSON, 720p H.264 proxy), Redis→Socket.IO real-time updates, and live Media Library UI.
- **Phase 3: Timeline Editor** — Interactive multi-track NLE workspace backed by `@cutcraft/timeline-engine`, Zustand store with undo/redo + debounced autosave, optimistic revision locking (`GET/PUT /api/v1/projects/:id/timeline`, `POST /operations`, `POST /operations/batch`), HTML5 preview player synced to playhead & playback speed, drag/drop from Media Library, clip moving, trim handles, snapping, split (`S`), delete (`Del`), track mute/visibility/lock, clip inspector, and keyboard shortcuts.
- **Phase 4: Rendering** — Pure timeline-to-FFmpeg filter graph compiler (`apps/worker/src/lib/renderGraph.ts`), BullMQ `VIDEO_RENDERING` worker (original high-res source media, H.264/AAC MP4 `+faststart`, aspect-ratio safe scaling, multi-track audio mixing, live Redis→Socket.IO progress), `/api/v1/projects/:id/render` & `/api/v1/render/*` APIs, live Editor Export modal, and Recent Exports page.
- **Phase 5: AI Intelligence** — Provider-independent LLM planner (`GEMINI_API_KEY` / `OPENAI_API_KEY` via native `fetch`), strict Zod + `@cutcraft/timeline-engine` dry-run validation, destructive-op tagging, optimistic revision lock, `AISession` persistence (`/api/v1/projects/:id/ai/plan`, `/execute`, `/:sessionId/reject`, `/history`), transcript endpoints (`/api/v1/assets/:id/transcript`), and live Approve/Reject Edit-Plan Preview Cards inside the Editor's AI Assistant tab.
- **Phase 6: Advanced AI** — Pending.
- **Phase 7: Production Readiness** — Pending.
