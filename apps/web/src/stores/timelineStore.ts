import { create } from 'zustand';
import type {
  AspectRatio,
  AssetDTO,
  Clip,
  EditOperation,
  ProjectDTO,
  SequenceState,
  Track,
  TrackType,
} from '@cutcraft/shared';
import { applyBatchOperations, applyOperation } from '@cutcraft/timeline-engine';
import { apiRequest } from '../lib/api';

interface HistoryEntry {
  label: string;
  forward: EditOperation[];
  inverse: EditOperation[];
  requiresSnapshot: boolean;
  prevSnapshot: SequenceState;
}

type SaveStatus = 'saved' | 'dirty' | 'saving' | 'error';

interface TimelineStore {
  project: ProjectDTO | null;
  sequence: SequenceState | null;
  revision: number;
  assets: AssetDTO[];
  loading: boolean;
  error: string | null;

  selectedClipIds: string[];
  playhead: number;
  isPlaying: boolean;
  zoom: number; // pixels per second
  snapEnabled: boolean;

  undoStack: HistoryEntry[];
  redoStack: HistoryEntry[];
  saveStatus: SaveStatus;
  saveError: string | null;
  autosaveTimer: ReturnType<typeof setTimeout> | null;

  loadEditor: (projectId: string) => Promise<void>;
  refreshAssets: () => Promise<void>;
  setPlayhead: (time: number) => void;
  setIsPlaying: (playing: boolean) => void;
  setZoom: (zoom: number) => void;
  setSnapEnabled: (snap: boolean) => void;
  selectClip: (clipId: string | null, multi?: boolean) => void;

  commitOperation: (op: EditOperation, label?: string) => void;
  commitBatch: (ops: EditOperation[], label?: string) => void;
  addClipFromAsset: (asset: AssetDTO, trackId?: string, startTime?: number) => void;
  deleteSelectedClips: () => void;
  splitAtPlayhead: () => void;
  duplicateSelectedClip: () => void;
  moveClip: (clipId: string, targetTrackId: string, newStart: number) => void;
  trimClip: (
    clipId: string,
    newTimelineStart: number,
    newTimelineEnd: number,
    newSourceStart: number,
    newSourceEnd: number,
  ) => void;
  changeClipVolume: (clipId: string, volume: number) => void;
  toggleMuteClip: (clipId: string) => void;
  changeClipSpeed: (clipId: string, speed: number) => void;
  changeAspectRatio: (ratio: AspectRatio) => void;
  addTrack: (type: TrackType) => void;
  toggleTrackFlag: (trackId: string, flag: 'muted' | 'locked' | 'visible') => void;
  updateClipTransform: (clipId: string, patch: Partial<Clip['transform']>) => void;
  applyServerSequence: (params: {
    sequence: SequenceState;
    revision: number;
    label: string;
    forward: EditOperation[];
    inverse: EditOperation[];
    requiresSnapshot?: boolean;
  }) => void;

  undo: () => void;
  redo: () => void;
  saveNow: () => Promise<void>;
  scheduleAutosave: () => void;
  reset: () => void;
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export const useTimelineStore = create<TimelineStore>((set, get) => ({
  project: null,
  sequence: null,
  revision: 0,
  assets: [],
  loading: false,
  error: null,

  selectedClipIds: [],
  playhead: 0,
  isPlaying: false,
  zoom: 48,
  snapEnabled: true,

  undoStack: [],
  redoStack: [],
  saveStatus: 'saved',
  saveError: null,
  autosaveTimer: null,

  loadEditor: async (projectId) => {
    set({ loading: true, error: null });
    try {
      const [project, timelineData, assets] = await Promise.all([
        apiRequest<ProjectDTO>(`/projects/${projectId}`),
        apiRequest<{ projectId: string; revision: number; sequence: SequenceState }>(
          `/projects/${projectId}/timeline`,
        ),
        apiRequest<AssetDTO[]>('/assets?limit=100'),
      ]);
      set({
        project,
        sequence: timelineData.sequence,
        revision: timelineData.revision,
        assets,
        loading: false,
        selectedClipIds: [],
        playhead: 0,
        isPlaying: false,
        undoStack: [],
        redoStack: [],
        saveStatus: 'saved',
        saveError: null,
      });
    } catch (err) {
      set({
        loading: false,
        error: err instanceof Error ? err.message : 'Failed to load editor workspace',
      });
    }
  },

  refreshAssets: async () => {
    try {
      const assets = await apiRequest<AssetDTO[]>('/assets?limit=100');
      set({ assets });
    } catch {
      // Non-fatal
    }
  },

  setPlayhead: (time) => set({ playhead: Math.max(0, Math.round(time * 1000) / 1000) }),
  setIsPlaying: (isPlaying) => set({ isPlaying }),
  setZoom: (zoom) => set({ zoom: Math.min(240, Math.max(10, Math.round(zoom))) }),
  setSnapEnabled: (snapEnabled) => set({ snapEnabled }),

  selectClip: (clipId, multi = false) => {
    if (!clipId) {
      set({ selectedClipIds: [] });
      return;
    }
    set((state) => {
      if (!multi) return { selectedClipIds: [clipId] };
      const exists = state.selectedClipIds.includes(clipId);
      return {
        selectedClipIds: exists
          ? state.selectedClipIds.filter((id) => id !== clipId)
          : [...state.selectedClipIds, clipId],
      };
    });
  },

  commitOperation: (op, label = op.type) => {
    const { sequence, undoStack, scheduleAutosave } = get();
    if (!sequence) return;
    try {
      const res = applyOperation(sequence, op);
      set({
        sequence: res.state,
        undoStack: [
          ...undoStack.slice(-49),
          {
            label,
            forward: [op],
            inverse: res.inverse,
            requiresSnapshot: res.requiresSnapshot,
            prevSnapshot: sequence,
          },
        ],
        redoStack: [],
        saveStatus: 'dirty',
        saveError: null,
      });
      scheduleAutosave();
    } catch (err) {
      set({ saveError: err instanceof Error ? err.message : 'Invalid timeline operation' });
    }
  },

  commitBatch: (ops, label = 'Batch edit') => {
    const { sequence, undoStack, scheduleAutosave } = get();
    if (!sequence || ops.length === 0) return;
    try {
      const res = applyBatchOperations(sequence, ops);
      set({
        sequence: res.state,
        undoStack: [
          ...undoStack.slice(-49),
          {
            label,
            forward: ops,
            inverse: res.inverse,
            requiresSnapshot: res.requiresSnapshot,
            prevSnapshot: sequence,
          },
        ],
        redoStack: [],
        saveStatus: 'dirty',
        saveError: null,
      });
      scheduleAutosave();
    } catch (err) {
      set({ saveError: err instanceof Error ? err.message : 'Invalid batch operation' });
    }
  },

  addClipFromAsset: (asset, trackId, startTime) => {
    const { sequence, playhead, commitOperation } = get();
    if (!sequence) return;

    const preferredType: TrackType =
      asset.type === 'audio' ? 'audio' : asset.type === 'image' ? 'overlay' : 'video';
    const targetTrack =
      (trackId ? sequence.tracks.find((t) => t.id === trackId) : null) ||
      sequence.tracks.find((t) => t.type === preferredType && !t.locked) ||
      sequence.tracks.find((t) => !t.locked);

    if (!targetTrack) return;

    const duration =
      asset.metadata.duration && asset.metadata.duration > 0
        ? asset.metadata.duration
        : asset.type === 'image'
          ? 5
          : 10;

    const start =
      typeof startTime === 'number'
        ? Math.max(0, Math.round(startTime * 1000) / 1000)
        : Math.max(0, Math.round(playhead * 1000) / 1000);

    const newClip: Clip = {
      id: makeId('clp'),
      assetId: asset.id,
      trackId: targetTrack.id,
      label: asset.displayFilename,
      timelineStart: start,
      timelineEnd: Math.round((start + duration) * 1000) / 1000,
      sourceStart: 0,
      sourceEnd: Math.round(duration * 1000) / 1000,
      playbackSpeed: 1,
      volume: 1,
      muted: false,
      enabled: true,
      transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, cropX: 0.5, cropY: 0.5 },
      effects: [],
      keyframes: [],
      transitionIn: null,
      transitionOut: null,
      captionData: null,
    };

    commitOperation({ type: 'ADD_CLIP', clip: newClip }, `Add ${asset.displayFilename}`);
    set({ selectedClipIds: [newClip.id] });
  },

  deleteSelectedClips: () => {
    const { selectedClipIds, commitBatch } = get();
    if (selectedClipIds.length === 0) return;
    commitBatch(
      selectedClipIds.map((clipId) => ({ type: 'DELETE_CLIP', clipId })),
      'Delete clips',
    );
    set({ selectedClipIds: [] });
  },

  splitAtPlayhead: () => {
    const { sequence, playhead, selectedClipIds, commitBatch } = get();
    if (!sequence) return;
    const candidates =
      selectedClipIds.length > 0
        ? sequence.clips.filter((c) => selectedClipIds.includes(c.id))
        : sequence.clips;

    const ops: EditOperation[] = [];
    const newIds: string[] = [];
    for (const clip of candidates) {
      if (playhead > clip.timelineStart + 0.05 && playhead < clip.timelineEnd - 0.05) {
        const newClipId = makeId('clp');
        ops.push({ type: 'SPLIT_CLIP', clipId: clip.id, splitTime: playhead, newClipId });
        newIds.push(newClipId);
      }
    }
    if (ops.length > 0) {
      commitBatch(ops, 'Split at playhead');
      set({ selectedClipIds: newIds });
    }
  },

  duplicateSelectedClip: () => {
    const { selectedClipIds, commitOperation } = get();
    if (selectedClipIds.length === 0) return;
    const newClipId = makeId('clp');
    commitOperation(
      { type: 'DUPLICATE_CLIP', clipId: selectedClipIds[0], newClipId, offsetSeconds: 0 },
      'Duplicate clip',
    );
    set({ selectedClipIds: [newClipId] });
  },

  moveClip: (clipId, targetTrackId, newStart) => {
    const { commitOperation } = get();
    commitOperation(
      {
        type: 'MOVE_CLIP',
        clipId,
        targetTrackId,
        newTimelineStart: Math.max(0, Math.round(newStart * 1000) / 1000),
      },
      'Move clip',
    );
  },

  trimClip: (clipId, newTimelineStart, newTimelineEnd, newSourceStart, newSourceEnd) => {
    const { commitOperation } = get();
    commitOperation(
      {
        type: 'TRIM_CLIP',
        clipId,
        newTimelineStart,
        newTimelineEnd,
        newSourceStart,
        newSourceEnd,
      },
      'Trim clip',
    );
  },

  changeClipVolume: (clipId, volume) => {
    get().commitOperation({ type: 'CHANGE_VOLUME', clipId, volume }, 'Change volume');
  },

  toggleMuteClip: (clipId) => {
    const clip = get().sequence?.clips.find((c) => c.id === clipId);
    if (!clip) return;
    get().commitOperation({ type: 'CHANGE_VOLUME', clipId, muted: !clip.muted }, 'Toggle mute');
  },

  changeClipSpeed: (clipId, speed) => {
    get().commitOperation({ type: 'CHANGE_SPEED', clipId, playbackSpeed: speed }, 'Change speed');
  },

  changeAspectRatio: (ratio) => {
    get().commitOperation({ type: 'CHANGE_ASPECT_RATIO', aspectRatio: ratio }, `Aspect ${ratio}`);
  },

  addTrack: (type) => {
    const { sequence, commitOperation } = get();
    if (!sequence) return;
    const count = sequence.tracks.filter((t) => t.type === type).length + 1;
    const labelMap: Record<TrackType, string> = {
      video: 'Video',
      overlay: 'Overlay',
      audio: 'Audio',
      caption: 'Captions',
      image: 'Image',
    };
    const track: Track = {
      id: makeId('trk'),
      type,
      name: `${labelMap[type]} ${count}`,
      order: sequence.tracks.length,
      muted: false,
      locked: false,
      visible: true,
      volume: 1,
    };
    commitOperation({ type: 'ADD_TRACK', track }, `Add ${track.name}`);
  },

  toggleTrackFlag: (trackId, flag) => {
    const { sequence, scheduleAutosave } = get();
    if (!sequence) return;
    const nextTracks = sequence.tracks.map((t) =>
      t.id === trackId ? { ...t, [flag]: !t[flag] } : t,
    );
    set({
      sequence: { ...sequence, tracks: nextTracks },
      saveStatus: 'dirty',
    });
    scheduleAutosave();
  },

  updateClipTransform: (clipId, patch) => {
    const { sequence, scheduleAutosave } = get();
    if (!sequence) return;
    const nextClips = sequence.clips.map((c) =>
      c.id === clipId ? { ...c, transform: { ...c.transform, ...patch } } : c,
    );
    set({
      sequence: { ...sequence, clips: nextClips },
      saveStatus: 'dirty',
    });
    scheduleAutosave();
  },

  applyServerSequence: ({ sequence: nextSeq, revision, label, forward, inverse, requiresSnapshot = false }) => {
    const { sequence, project, undoStack } = get();
    if (!sequence) return;
    set({
      sequence: nextSeq,
      revision,
      project: project
        ? {
            ...project,
            revision,
            aspectRatio: nextSeq.aspectRatio,
            resolution: nextSeq.resolution,
            duration: nextSeq.duration,
          }
        : project,
      undoStack: [
        ...undoStack.slice(-49),
        { label, forward, inverse, requiresSnapshot, prevSnapshot: sequence },
      ],
      redoStack: [],
      saveStatus: 'saved',
      saveError: null,
    });
  },

  undo: () => {
    const { sequence, undoStack, redoStack, scheduleAutosave } = get();
    if (!sequence || undoStack.length === 0) return;
    const entry = undoStack[undoStack.length - 1];
    try {
      const nextState =
        !entry.requiresSnapshot && entry.inverse.length > 0
          ? applyBatchOperations(sequence, entry.inverse).state
          : entry.prevSnapshot;
      set({
        sequence: nextState,
        undoStack: undoStack.slice(0, -1),
        redoStack: [...redoStack, entry],
        saveStatus: 'dirty',
      });
      scheduleAutosave();
    } catch {
      set({
        sequence: entry.prevSnapshot,
        undoStack: undoStack.slice(0, -1),
        redoStack: [...redoStack, entry],
        saveStatus: 'dirty',
      });
      scheduleAutosave();
    }
  },

  redo: () => {
    const { sequence, undoStack, redoStack, scheduleAutosave } = get();
    if (!sequence || redoStack.length === 0) return;
    const entry = redoStack[redoStack.length - 1];
    try {
      const res = applyBatchOperations(sequence, entry.forward);
      set({
        sequence: res.state,
        undoStack: [...undoStack, entry],
        redoStack: redoStack.slice(0, -1),
        saveStatus: 'dirty',
      });
      scheduleAutosave();
    } catch (err) {
      set({ saveError: err instanceof Error ? err.message : 'Redo failed' });
    }
  },

  scheduleAutosave: () => {
    const existing = get().autosaveTimer;
    if (existing) clearTimeout(existing);
    const timer = setTimeout(() => {
      void get().saveNow();
    }, 900);
    set({ autosaveTimer: timer });
  },

  saveNow: async () => {
    const { project, sequence, revision, autosaveTimer } = get();
    if (autosaveTimer) {
      clearTimeout(autosaveTimer);
      set({ autosaveTimer: null });
    }
    if (!project || !sequence) return;
    set({ saveStatus: 'saving', saveError: null });
    try {
      const result = await apiRequest<{ revision: number; sequence: SequenceState }>(
        `/projects/${project.id}/timeline`,
        {
          method: 'PUT',
          body: JSON.stringify({
            baseRevision: revision,
            sequence,
          }),
        },
      );
      set({
        revision: result.revision,
        saveStatus: 'saved',
        saveError: null,
        project: {
          ...project,
          revision: result.revision,
          aspectRatio: result.sequence.aspectRatio,
          resolution: result.sequence.resolution,
          duration: result.sequence.duration,
        },
      });
    } catch (err) {
      set({
        saveStatus: 'error',
        saveError: err instanceof Error ? err.message : 'Autosave failed',
      });
    }
  },

  reset: () => {
    const existing = get().autosaveTimer;
    if (existing) clearTimeout(existing);
    set({
      project: null,
      sequence: null,
      revision: 0,
      selectedClipIds: [],
      playhead: 0,
      isPlaying: false,
      undoStack: [],
      redoStack: [],
      saveStatus: 'saved',
      saveError: null,
      autosaveTimer: null,
    });
  },
}));
