import type { AssetDTO, InitiateUploadResponseDTO } from '@cutcraft/shared';
import { apiRequest } from './api';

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
        const etag = xhr.getResponseHeader('ETag') || xhr.getResponseHeader('etag') || '';
        resolve(etag.replace(/^"|"$/g, ''));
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
  onProgress({ progress: 0, status: 'initiating' });

  const init = await apiRequest<InitiateUploadResponseDTO>('/assets/upload/initiate', {
    method: 'POST',
    body: JSON.stringify({
      filename: file.name,
      mimeType: file.type || 'application/octet-stream',
      fileSizeBytes: file.size,
      projectId: projectId ?? null,
    }),
  });

  onProgress({ progress: 0, status: 'uploading', uploadId: init.uploadId, assetId: init.assetId });

  const completedParts: Array<{ partNumber: number; etag: string }> = [];
  let uploadedBytesBeforePart = 0;

  try {
    for (let partNumber = 1; partNumber <= init.totalParts; partNumber++) {
      if (signal.aborted) {
        throw new Error('Upload cancelled');
      }

      const start = (partNumber - 1) * init.partSizeBytes;
      const end = Math.min(file.size, start + init.partSizeBytes);
      const chunk = file.slice(start, end);

      const { url } = await apiRequest<{ url: string }>(`/assets/upload/${init.uploadId}/part-url`, {
        method: 'POST',
        body: JSON.stringify({ partNumber }),
      });

      const etag = await uploadChunkWithProgress(url, chunk, signal, (loaded) => {
        const totalLoaded = uploadedBytesBeforePart + loaded;
        const pct = Math.min(99, Math.round((totalLoaded / Math.max(1, file.size)) * 100));
        onProgress({ progress: pct, status: 'uploading', uploadId: init.uploadId, assetId: init.assetId });
      });

      uploadedBytesBeforePart += chunk.size;
      completedParts.push({ partNumber, etag: etag || `"part-${partNumber}"` });
    }

    onProgress({ progress: 99, status: 'completing', uploadId: init.uploadId, assetId: init.assetId });

    const asset = await apiRequest<AssetDTO>(`/assets/upload/${init.uploadId}/complete`, {
      method: 'POST',
      body: JSON.stringify({ parts: completedParts }),
    });

    onProgress({ progress: 100, status: 'completed', uploadId: init.uploadId, assetId: asset.id });
    return asset;
  } catch (err) {
    if (signal.aborted) {
      await apiRequest(`/assets/upload/${init.uploadId}/abort`, { method: 'POST' }).catch(() => undefined);
    }
    throw err;
  }
}
