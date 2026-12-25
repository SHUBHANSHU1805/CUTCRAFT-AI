import path from 'node:path';
import type { Job, Queue } from 'bullmq';
import { WorkerAssetModel } from '../lib/assetModel.js';
import {
  createSafeTempDir,
  downloadObjectToFile,
  removeTempDir,
  uploadBufferToObject,
  uploadFileToObject,
} from '../lib/storage.js';
import {
  extractWaveformJson,
  generateContactSheet,
  generateThumbnail,
  probeMediaFile,
} from '../lib/media.js';
import { publishAssetEvent } from '../lib/events.js';

export interface MediaIngestionJobData {
  assetId: string;
  ownerId: string;
  projectId: string | null;
  storageKey: string;
  mimeType: string;
  type: 'video' | 'audio' | 'image';
}

export function createMediaIngestionProcessor(proxyQueue: Queue) {
  return async (job: Job<MediaIngestionJobData>) => {
    const { assetId, ownerId, projectId, storageKey, type } = job.data;
    const asset = await WorkerAssetModel.findById(assetId);
    if (!asset) return;

    // Idempotency guard: skip duplicate jobs for already-ready assets
    if (asset.processingState === 'READY' || asset.processingState === 'DELETING') {
      return { skipped: true, reason: `Asset already in state ${asset.processingState}` };
    }

    const tempDir = await createSafeTempDir(`ingest-${assetId}`);
    const inputPath = path.join(tempDir, `input${path.extname(storageKey) || '.bin'}`);
    const basePrefix = `users/${ownerId}/assets/${assetId}`;

    try {
      asset.processingState = 'VALIDATING';
      asset.processingStatus = 'processing';
      asset.processingProgress = 15;
      asset.stages.validation = 'running';
      asset.processingError = null;
      await asset.save();

      await publishAssetEvent({
        event: 'asset:processing',
        ownerId,
        projectId,
        assetId,
        processingState: 'VALIDATING',
        progress: 15,
        stages: asset.stages,
        timestamp: new Date().toISOString(),
      });

      await downloadObjectToFile(storageKey, inputPath);

      asset.stages.validation = 'completed';
      asset.processingState = 'PROCESSING';
      asset.stages.metadata = 'running';
      asset.processingProgress = 30;
      await asset.save();

      const metadata = await probeMediaFile(inputPath);
      asset.metadata = metadata;
      asset.stages.metadata = 'completed';
      asset.processingProgress = 50;
      await asset.save();

      await publishAssetEvent({
        event: 'asset:metadata-ready',
        ownerId,
        projectId,
        assetId,
        processingState: 'PROCESSING',
        progress: 50,
        stages: asset.stages,
        metadata,
        timestamp: new Date().toISOString(),
      });

      // Thumbnail & contact sheet for video; thumbnail for image
      if (type === 'video' && metadata.hasVideo) {
        asset.stages.thumbnail = 'running';
        await asset.save();
        const thumbPath = path.join(tempDir, 'thumb.jpg');
        const thumbTime = metadata.duration ? Math.min(1, metadata.duration / 3) : 0;
        await generateThumbnail(inputPath, thumbPath, thumbTime);
        const thumbKey = `${basePrefix}/thumb.jpg`;
        await uploadFileToObject(thumbPath, thumbKey, 'image/jpeg');
        asset.thumbnailKeys = [thumbKey];

        if (metadata.duration && metadata.duration >= 3) {
          const sheetPath = path.join(tempDir, 'contact_sheet.jpg');
          await generateContactSheet(inputPath, sheetPath, metadata.duration).catch(() => undefined);
          const fs = await import('node:fs');
          if (fs.existsSync(sheetPath)) {
            const sheetKey = `${basePrefix}/contact_sheet.jpg`;
            await uploadFileToObject(sheetPath, sheetKey, 'image/jpeg');
            asset.contactSheetKey = sheetKey;
          }
        }
        asset.stages.thumbnail = 'completed';
      } else if (type === 'image') {
        asset.thumbnailKeys = [storageKey];
        asset.stages.thumbnail = 'completed';
      } else {
        asset.stages.thumbnail = 'skipped';
      }

      // Waveform extraction for audio-containing files
      if (metadata.hasAudio) {
        asset.stages.waveform = 'running';
        await asset.save();
        const pcmPath = path.join(tempDir, 'audio.pcm');
        const waveformBuffer = await extractWaveformJson(inputPath, pcmPath);
        const waveformKey = `${basePrefix}/waveform.json`;
        await uploadBufferToObject(waveformBuffer, waveformKey, 'application/json');
        asset.waveformKey = waveformKey;
        asset.stages.waveform = 'completed';
      } else {
        asset.stages.waveform = 'skipped';
      }

      asset.processingProgress = 70;
      await asset.save();

      // Schedule proxy generation for video; otherwise mark READY
      if (type === 'video' && metadata.hasVideo) {
        asset.processingState = 'PROXY_GENERATING';
        asset.stages.proxy = 'pending';
        await asset.save();

        await proxyQueue.add(
          'generate-proxy',
          {
            assetId,
            ownerId,
            projectId,
            storageKey,
            duration: metadata.duration,
          },
          { jobId: `proxy:${assetId}:r${asset.retryCount}` },
        );
      } else {
        asset.stages.proxy = 'skipped';
        asset.processingState = 'READY';
        asset.processingStatus = 'ready';
        asset.processingProgress = 100;
        await asset.save();

        await publishAssetEvent({
          event: 'asset:ready',
          ownerId,
          projectId,
          assetId,
          processingState: 'READY',
          progress: 100,
          stages: asset.stages,
          metadata,
          timestamp: new Date().toISOString(),
        });
      }

      return { ok: true, assetId };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      asset.processingState = 'FAILED';
      asset.processingStatus = 'failed';
      asset.processingError = message;
      if (asset.stages.validation === 'running') asset.stages.validation = 'failed';
      if (asset.stages.metadata === 'running') asset.stages.metadata = 'failed';
      if (asset.stages.thumbnail === 'running') asset.stages.thumbnail = 'failed';
      if (asset.stages.waveform === 'running') asset.stages.waveform = 'failed';
      await asset.save();

      await publishAssetEvent({
        event: 'asset:failed',
        ownerId,
        projectId,
        assetId,
        processingState: 'FAILED',
        progress: asset.processingProgress,
        stages: asset.stages,
        error: message,
        timestamp: new Date().toISOString(),
      });
      throw err;
    } finally {
      await removeTempDir(tempDir);
    }
  };
}
