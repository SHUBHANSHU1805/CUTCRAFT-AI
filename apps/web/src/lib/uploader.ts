import type { AssetDTO, InitiateUploadResponseDTO } from '@cutcraft/shared';
import { apiRequest } from './api';

const RESUMABLE_STORAGE_KEY = 'cutcraft_active_uploads_v1';

export interface ActiveUpload {
  id: string;
  uploadId?: string;
  assetId?: string;
  filename: string;
  sizeBytes: number;
  progress: number;
  status: 'initiating' | 'uploading' | 'completing' | 'completed' | 'aborted' | 'failed';
  error?: string;
  abortController: AbortController;
}

interface PersistedUploadSession {
  uploadId: string;
  assetId: string;
  filename: string;
  fileSizeBytes: number;
  partSizeBytes: number;
  totalParts: number;
  expiresAt: string;
  projectId: string | null;
}

function readPersistedSessions(): PersistedUploadSession[] {
  try {
    const raw = localStorage.getItem(RESUMABLE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as PersistedUploadSession[];
    const now = Date.now();
    return Array.isArray(parsed)
      ? parsed.filter((s) => new Date(s.expiresAt).getTime() > now)
      : [];
  } catch {
    return [];
  }
}

function savePersistedSession(session: PersistedUploadSession): void {
  const existing = readPersistedSessions().filter((s) => s.uploadId !== session.uploadId);
  localStorage.setItem(RESUMABLE_STORAGE_KEY, JSON.stringify([...existing, session]));
}

function removePersistedSession(uploadId: string): void {
  const remaining = readPersistedSessions().filter((s) => s.uploadId !== uploadId);
  localStorage.setItem(RESUMABLE_STORAGE_KEY, JSON.stringify(remaining));
}

function findMatchingPersistedSession(file: File, projectId: string | null): PersistedUploadSession | null {
  return (
    readPersistedSessions().find(
      (s) =>
        s.filename === file.name &&
        s.fileSizeBytes === file.size &&
        s.projectId === projectId,
    ) ?? null
  );
}

function uploadChunkWithProgress(
  url: string,
  chunk: Blob,
  signal: AbortSignal,
  onLoaded: (loadedBytes: number) => void,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url, true);

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable) {
        onLoaded(evt.loaded);
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        const rawEtag = xhr.getResponseHeader('ETag') || xhr.getResponseHeader('etag');
        if (!rawEtag) {
          reject(
            new Error(
              'Object storage response did not expose ETag header. Ensure bucket CORS ExposeHeaders includes ETag.',
            ),
          );
          return;
        }
        resolve(rawEtag.replace(/^"|"$/g, ''));
      } else {
        reject(new Error(`Part upload failed with HTTP ${xhr.status}`));
      }
    };

    xhr.onerror = () => reject(new Error('Network error while uploading part to object storage'));
    xhr.onabort = () => reject(new Error('Upload cancelled'));

    const onAbort = () => xhr.abort();
    signal.addEventListener('abort', onAbort, { once: true });
    xhr.onloadend = () => signal.removeEventListener('abort', onAbort);

    xhr.send(chunk);
  });
}

export async function performMultipartUpload(
  file: File,
  signal: AbortSignal,
  onProgress: (update: {
    progress: number;
    status: ActiveUpload['status'];
    uploadId?: string;
    assetId?: string;
  }) => void,
  projectId?: string | null,
): Promise<AssetDTO> {
  const normalizedProjectId = projectId ?? null;
  onProgress({ progress: 0, status: 'initiating' });

  let session: PersistedUploadSession | null = findMatchingPersistedSession(file, normalizedProjectId);
  const completedPartsMap = new Map<number, string>();
  let uploadedBytesBeforePart = 0;

  // Attempt genuine resume by reconciling with actual S3 multipart parts
  if (session) {
    try {
      const serverParts = await apiRequest<{
        uploadId: string;
        assetId: string;
        partSizeBytes: number;
        totalParts: number;
        expiresAt: string;
        parts: Array<{ partNumber: number; etag: string; size: number }>;
      }>(`/assets/upload/${session.uploadId}/parts`);

      for (const p of serverParts.parts) {
        completedPartsMap.set(p.partNumber, p.etag);
        uploadedBytesBeforePart += p.size;
      }
    } catch {
      // Session expired or deleted server-side — start fresh cleanly
      removePersistedSession(session.uploadId);
      session = null;
      uploadedBytesBeforePart = 0;
    }
  }

  if (!session) {
    const init = await apiRequest<InitiateUploadResponseDTO>('/assets/upload/initiate', {
      method: 'POST',
      body: JSON.stringify({
        filename: file.name,
        mimeType: file.type || 'application/octet-stream',
        fileSizeBytes: file.size,
        projectId: normalizedProjectId,
      }),
    });
    session = {
      uploadId: init.uploadId,
      assetId: init.assetId,
      filename: file.name,
      fileSizeBytes: file.size,
      partSizeBytes: init.partSizeBytes,
      totalParts: init.totalParts,
      expiresAt: init.expiresAt,
      projectId: normalizedProjectId,
    };
    savePersistedSession(session);
  }

  const initialPct = Math.min(99, Math.round((uploadedBytesBeforePart / Math.max(1, file.size)) * 100));
  onProgress({
    progress: initialPct,
    status: 'uploading',
    uploadId: session.uploadId,
    assetId: session.assetId,
  });

  try {
    for (let partNumber = 1; partNumber <= session.totalParts; partNumber++) {
      if (completedPartsMap.has(partNumber)) {
        continue; // Already uploaded & verified in S3!
      }
      if (signal.aborted) {
        throw new Error('Upload cancelled');
      }

      const start = (partNumber - 1) * session.partSizeBytes;
      const end = Math.min(file.size, start + session.partSizeBytes);
      const chunk = file.slice(start, end);

      const { url } = await apiRequest<{ url: string }>(`/assets/upload/${session.uploadId}/part-url`, {
        method: 'POST',
        body: JSON.stringify({ partNumber }),
      });

      const etag = await uploadChunkWithProgress(url, chunk, signal, (loaded) => {
        const totalLoaded = uploadedBytesBeforePart + loaded;
        const pct = Math.min(99, Math.round((totalLoaded / Math.max(1, file.size)) * 100));
        onProgress({
          progress: pct,
          status: 'uploading',
          uploadId: session!.uploadId,
          assetId: session!.assetId,
        });
      });

      uploadedBytesBeforePart += chunk.size;
      completedPartsMap.set(partNumber, etag);
    }

    onProgress({
      progress: 99,
      status: 'completing',
      uploadId: session.uploadId,
      assetId: session.assetId,
    });

    const parts = Array.from(completedPartsMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([partNumber, etag]) => ({ partNumber, etag }));

    const asset = await apiRequest<AssetDTO>(`/assets/upload/${session.uploadId}/complete`, {
      method: 'POST',
      body: JSON.stringify({ parts }),
    });

    removePersistedSession(session.uploadId);
    onProgress({ progress: 100, status: 'completed', uploadId: session.uploadId, assetId: asset.id });
    return asset;
  } catch (err) {
    if (signal.aborted) {
      await apiRequest(`/assets/upload/${session.uploadId}/abort`, { method: 'POST' }).catch(() => undefined);
      removePersistedSession(session.uploadId);
    }
    throw err;
  }
}
