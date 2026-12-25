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
- Docker (for MongoDB, Redis, MinIO) — or local MongoDB + Redis instances
- FFmpeg & FFprobe (required for Phase 2+ media processing & rendering)

### 1. Start infrastructure
```bash
cp .env.example .env
npm run infra:up
```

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

- **Phase 1: Foundation** — Monorepo, shared schemas, timeline engine core, MongoDB/Mongoose models, JWT auth, project CRUD, Socket.IO gateway, worker scaffold, dark-theme frontend shell & dashboard.
- **Phase 2: Media System** — Pending (S3 multipart presigned uploads, FFprobe metadata, thumbnails, proxies, waveforms).
- **Phase 3: Timeline Editor** — Pending (interactive canvas/DOM multi-track timeline, drag/drop, waveforms, scrubbing, autosave).
- **Phase 4: Rendering** — Pending (timeline-to-FFmpeg filter graph compiler, async BullMQ rendering, live progress).
- **Phase 5: AI Intelligence** — Pending (provider abstractions, transcription, scene detection, AI edit planner & approval UI).
- **Phase 6: Advanced AI** — Pending (B-roll suggestions, captions, silence removal, Shorts Studio).
- **Phase 7: Production Readiness** — Pending (full version history UI, benchmarks, Dockerfiles, monitoring).
