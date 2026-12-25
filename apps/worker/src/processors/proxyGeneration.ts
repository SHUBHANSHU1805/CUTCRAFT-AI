import path from 'node:path';
import type { Job } from 'bullmq';
import { WorkerAssetModel } from '../lib/assetModel.js';
import {
  createSafeTempDir,
  downloadObjectToFile,
  removeTempDir,
  uploadFileToObject,
} from '../lib/storage.js';
import { generateProxyVideo } from '../lib/media.js';
import { publishAssetEvent } from '../lib/events.js';

export interface ProxyJobData {
  assetId: string;
  ownerId: string;
  projectId: string | null;
  storageKey: string;
  duration: number | null;
}

export async function processProxyGeneration(job: Job<ProxyJobData>) {
  const { assetId, ownerId, projectId, storageKey, duration } = job.data;
  const asset = await WorkerAssetModel.findById(assetId);
  if (!asset) return;

  // Idempotency guard
  if (asset.processingState === 'READY' && asset.proxyKey) {
    return { skipped: true, reason: 'Proxy already generated' };
  }
  if (asset.processingState === 'DELETING') {
    return { skipped: true, reason: 'Asset is being deleted' };
  }

  const tempDir = await createSafeTempDir(`proxy-${assetId}`);
  const inputPath = path.join(tempDir, `input${path.extname(storageKey) || '.mp4'}`);
  const outputPath = path.join(tempDir, 'proxy.mp4');
  const proxyKey = `users/${ownerId}/assets/${assetId}/proxy_720p.mp4`;

  try {
    asset.processingState = 'PROXY_GENERATING';
    asset.stages.proxy = 'running';
    await asset.save();

    await downloadObjectToFile(storageKey, inputPath);

    let lastEmittedPct = -1;
    await generateProxyVideo(inputPath, outputPath, duration, (pct) => {
      if (pct >= lastEmittedPct + 10 || pct === 100) {
        lastEmittedPct = pct;
        const overall = Math.min(99, 70 + Math.round(pct * 0.28));
        void job.updateProgress(pct);
        void publishAssetEvent({
          event: 'asset:proxy-progress',
          ownerId,
          projectId,
          assetId,
          processingState: 'PROXY_GENERATING',
          progress: overall,
          stages: asset.stages,
          timestamp: new Date().toISOString(),
        });
      }
    });

    await uploadFileToObject(outputPath, proxyKey, 'video/mp4');

    asset.proxyKey = proxyKey;
    asset.stages.proxy = 'completed';
    asset.processingState = 'READY';
    asset.processingStatus = 'ready';
    asset.processingProgress = 100;
    asset.processingError = null;
    await asset.save();

    await publishAssetEvent({
      event: 'asset:ready',
      ownerId,
      projectId,
      assetId,
      processingState: 'READY',
      progress: 100,
      stages: asset.stages,
      metadata: asset.metadata,
      timestamp: new Date().toISOString(),
    });

    return { ok: true, proxyKey };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    asset.stages.proxy = 'failed';
    asset.processingState = 'FAILED';
    asset.processingStatus = 'failed';
    asset.processingError = message;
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
}
