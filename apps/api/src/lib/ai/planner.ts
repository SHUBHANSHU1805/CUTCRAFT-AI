import {
  AIPlanLLMResponseSchema,
  describeEditOperation,
  type AIPlannedOperationDTO,
  type SequenceState,
} from '@cutcraft/shared';
import { applyBatchOperations } from '@cutcraft/timeline-engine';
import type { LLMProvider } from './provider.js';

export interface PlanGenerationResult {
  summary: string;
  provider: string;
  operations: AIPlannedOperationDTO[];
}

export function buildPlannerSystemPrompt(): string {
  return [
    'You are CUTCRAFT AI, an expert non-linear video editing agent.',
    'You NEVER execute shell commands, FFmpeg, or database queries.',
    'You ONLY output strict JSON matching this schema:',
    '{ "summary": "concise human-readable plan", "operations": [ EditOperation ] }',
    'Supported operation types:',
    '- DELETE_CLIP: { type, clipId }',
    '- TRIM_CLIP: { type, clipId, newTimelineStart, newTimelineEnd, newSourceStart, newSourceEnd }',
    '- SPLIT_CLIP: { type, clipId, splitTime, newClipId }',
    '- MOVE_CLIP: { type, clipId, targetTrackId, newTimelineStart }',
    '- DUPLICATE_CLIP: { type, clipId, newClipId, offsetSeconds }',
    '- CHANGE_SPEED: { type, clipId, playbackSpeed }',
    '- CHANGE_VOLUME: { type, clipId, volume?, muted? }',
    '- CHANGE_ASPECT_RATIO: { type, aspectRatio: "16:9"|"9:16"|"1:1"|"4:5" }',
    '- REMOVE_SILENCE: { type, ranges: [{ start, end }] }',
    'Only reference clipId and trackId values present in the provided timeline context.',
    'Keep timelineStart < timelineEnd and sourceStart <= sourceEnd.',
    'Return ONLY valid JSON with no markdown fences.',
  ].join('\n');
}

export function buildPlannerUserPrompt(
  prompt: string,
  sequence: SequenceState,
): string {
  const compactContext = {
    sequenceId: sequence.id,
    aspectRatio: sequence.aspectRatio,
    resolution: sequence.resolution,
    frameRate: sequence.frameRate,
    duration: sequence.duration,
    tracks: sequence.tracks.map((t) => ({
      id: t.id,
      type: t.type,
      name: t.name,
      locked: t.locked,
      muted: t.muted,
    })),
    clips: sequence.clips.map((c) => ({
      id: c.id,
      trackId: c.trackId,
      label: c.label,
      timelineStart: c.timelineStart,
      timelineEnd: c.timelineEnd,
      sourceStart: c.sourceStart,
      sourceEnd: c.sourceEnd,
      playbackSpeed: c.playbackSpeed,
      volume: c.volume,
      muted: c.muted,
    })),
  };

  return `USER INSTRUCTION:\n${prompt}\n\nCURRENT TIMELINE JSON:\n${JSON.stringify(compactContext)}`;
}

/**
 * Parses, schema-validates, and dry-run validates an LLM JSON edit plan against
 * the actual current SequenceState before showing it to the user for approval.
 */
export function validateAndAnnotatePlan(
  rawJson: string,
  sequence: SequenceState,
  providerName: string,
): PlanGenerationResult {
  let decoded: unknown;
  try {
    decoded = JSON.parse(rawJson);
  } catch {
    throw new Error('AI provider returned invalid JSON');
  }

  const parsed = AIPlanLLMResponseSchema.safeParse(decoded);
  if (!parsed.success) {
    throw new Error(
      `AI plan failed schema validation: ${parsed.error.issues.map((i) => i.message).join('; ')}`,
    );
  }

  // Dry-run validate the entire batch atomically against the timeline engine
  applyBatchOperations(sequence, parsed.data.operations);

  const annotated: AIPlannedOperationDTO[] = parsed.data.operations.map((op, index) => {
    const info = describeEditOperation(op);
    return {
      index,
      type: op.type,
      description: info.description,
      destructive: info.destructive,
      affectedClipIds: info.affectedClipIds,
      operation: op,
    };
  });

  return {
    summary: parsed.data.summary,
    provider: providerName,
    operations: annotated,
  };
}

export async function generateEditPlan(
  provider: LLMProvider,
  prompt: string,
  sequence: SequenceState,
): Promise<PlanGenerationResult> {
  const raw = await provider.generateJson(
    buildPlannerSystemPrompt(),
    buildPlannerUserPrompt(prompt, sequence),
  );
  return validateAndAnnotatePlan(raw, sequence, provider.name);
}
