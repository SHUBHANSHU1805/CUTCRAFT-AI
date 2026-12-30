import crypto from 'node:crypto';
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateBucketCommand,
  CreateMultipartUploadCommand,
  DeleteObjectsCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  ListPartsCommand,
  PutBucketCorsCommand,
  S3Client,
  UploadPartCommand,
  GetObjectCommand,
  type CompletedPart,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { env } from '../config/env.js';
import { logger } from './logger.js';

export const s3Client = new S3Client({
  region: env.S3_REGION,
  endpoint: env.S3_ENDPOINT,
  forcePathStyle: env.S3_FORCE_PATH_STYLE,
  credentials: {
    accessKeyId: env.S3_ACCESS_KEY,
    secretAccessKey: env.S3_SECRET_KEY,
  },
});

const BUCKET = env.S3_BUCKET;

/**
 * Generates a unique, traversal-proof S3 object key scoped to ownerId and assetId.
 */
export function buildOriginalStorageKey(ownerId: string, assetId: string, safeExtension: string): string {
  const token = crypto.randomBytes(6).toString('hex');
  const ext = safeExtension.startsWith('.') ? safeExtension : `.${safeExtension}`;
  const cleanExt = ext.replace(/[^a-z0-9.]/gi, '').toLowerCase() || '.bin';
  return `users/${ownerId}/assets/${assetId}/original_${token}${cleanExt}`;
}

export function assertKeyOwnership(key: string, ownerId: string): void {
  const expectedPrefix = `users/${ownerId}/assets/`;
  if (!key || key.includes('..') || !key.startsWith(expectedPrefix)) {
    throw new Error('Forbidden object key access');
  }
}

/**
 * Ensures the private MinIO/S3 bucket exists and configures CORS for browser multipart uploads.
 * Does NOT make the bucket public — all reads/writes use short-lived presigned URLs.
 */
export async function ensurePrivateBucket(): Promise<void> {
  try {
    await s3Client.send(new HeadBucketCommand({ Bucket: BUCKET }));
  } catch {
    await s3Client.send(new CreateBucketCommand({ Bucket: BUCKET }));
    logger.info('Created private S3/MinIO bucket', { bucket: BUCKET });
  }

  // Configure CORS so browsers can PUT multipart chunks directly to MinIO and read ETag headers
  try {
    const origins = env.CORS_ORIGIN.split(',').map((o) => o.trim()).filter(Boolean);
    await s3Client.send(
      new PutBucketCorsCommand({
        Bucket: BUCKET,
        CORSConfiguration: {
          CORSRules: [
            {
              AllowedOrigins: origins.length > 0 ? origins : ['http://localhost:5173'],
              AllowedMethods: ['GET', 'PUT', 'HEAD'],
              AllowedHeaders: ['*'],
              ExposeHeaders: ['ETag', 'Content-Length', 'Content-Range'],
              MaxAgeSeconds: 3600,
            },
          ],
        },
      }),
    );
  } catch (err) {
    logger.warn('Could not apply CORS configuration to bucket (continuing)', {
      bucket: BUCKET,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

export async function initiateMultipartUpload(key: string, mimeType: string): Promise<string> {
  const result = await s3Client.send(
    new CreateMultipartUploadCommand({
      Bucket: BUCKET,
      Key: key,
      ContentType: mimeType,
    }),
  );
  if (!result.UploadId) {
    throw new Error('Object storage did not return a multipart UploadId');
  }
  return result.UploadId;
}

export async function signMultipartPartUrl(
  key: string,
  s3UploadId: string,
  partNumber: number,
  expiresInSeconds = env.S3_PRESIGN_EXPIRES_SECONDS,
): Promise<string> {
  const cmd = new UploadPartCommand({
    Bucket: BUCKET,
    Key: key,
    UploadId: s3UploadId,
    PartNumber: partNumber,
  });
  return getSignedUrl(s3Client, cmd, { expiresIn: expiresInSeconds });
}

export async function completeMultipartUpload(
  key: string,
  s3UploadId: string,
  parts: Array<{ partNumber: number; etag: string }>,
): Promise<void> {
  const completedParts: CompletedPart[] = parts
    .slice()
    .sort((a, b) => a.partNumber - b.partNumber)
    .map((p) => ({
      PartNumber: p.partNumber,
      ETag: p.etag.replace(/^"|"$/g, ''),
    }));

  await s3Client.send(
    new CompleteMultipartUploadCommand({
      Bucket: BUCKET,
      Key: key,
      UploadId: s3UploadId,
      MultipartUpload: { Parts: completedParts },
    }),
  );
}

export async function abortMultipartUpload(key: string, s3UploadId: string): Promise<void> {
  await s3Client.send(
    new AbortMultipartUploadCommand({
      Bucket: BUCKET,
      Key: key,
      UploadId: s3UploadId,
    }),
  );
}

export async function verifyObjectExists(key: string): Promise<{ exists: boolean; contentLength?: number; contentType?: string }> {
  try {
    const head = await s3Client.send(new HeadObjectCommand({ Bucket: BUCKET, Key: key }));
    return {
      exists: true,
      contentLength: head.ContentLength,
      contentType: head.ContentType,
    };
  } catch {
    return { exists: false };
  }
}

export async function signDownloadUrl(
  key: string,
  expiresInSeconds = env.S3_PRESIGN_EXPIRES_SECONDS,
): Promise<string> {
  const cmd = new GetObjectCommand({
    Bucket: BUCKET,
    Key: key,
  });
  return getSignedUrl(s3Client, cmd, { expiresIn: expiresInSeconds });
}

export async function listUploadedParts(
  key: string,
  s3UploadId: string,
): Promise<Array<{ partNumber: number; etag: string; size: number }>> {
  const parts: Array<{ partNumber: number; etag: string; size: number }> = [];
  let marker: string | undefined;

  do {
    const res = await s3Client.send(
      new ListPartsCommand({
        Bucket: BUCKET,
        Key: key,
        UploadId: s3UploadId,
        PartNumberMarker: marker,
      }),
    );
    for (const part of res.Parts ?? []) {
      if (part.PartNumber && part.ETag) {
        parts.push({
          partNumber: part.PartNumber,
          etag: part.ETag.replace(/^"|"$/g, ''),
          size: part.Size ?? 0,
        });
      }
    }
    marker = res.IsTruncated ? res.NextPartNumberMarker : undefined;
  } while (marker);

  return parts.sort((a, b) => a.partNumber - b.partNumber);
}

export async function deleteObjects(keys: string[]): Promise<void> {
  const uniqueKeys = Array.from(new Set(keys.filter(Boolean)));
  if (uniqueKeys.length === 0) return;

  await s3Client.send(
    new DeleteObjectsCommand({
      Bucket: BUCKET,
      Delete: {
        Objects: uniqueKeys.map((Key) => ({ Key })),
        Quiet: true,
      },
    }),
  );
}
