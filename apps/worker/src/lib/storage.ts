import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { pipeline } from 'node:stream/promises';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';

const bucket = process.env.S3_BUCKET || 'cutcraft-media';

export const workerS3 = new S3Client({
  region: process.env.S3_REGION || 'us-east-1',
  endpoint: process.env.S3_ENDPOINT || 'http://localhost:9000',
  forcePathStyle: process.env.S3_FORCE_PATH_STYLE !== 'false',
  credentials: {
    accessKeyId: process.env.S3_ACCESS_KEY || 'minioadmin',
    secretAccessKey: process.env.S3_SECRET_KEY || 'minioadmin',
  },
});

export async function createSafeTempDir(prefix: string): Promise<string> {
  return fs.promises.mkdtemp(path.join(os.tmpdir(), `cutcraft-${prefix}-`));
}

export async function removeTempDir(dir: string): Promise<void> {
  await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => undefined);
}

export async function downloadObjectToFile(key: string, destinationPath: string): Promise<void> {
  const res = await workerS3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  if (!res.Body) {
    throw new Error(`Object "${key}" returned an empty body`);
  }
  await pipeline(res.Body as NodeJS.ReadableStream, fs.createWriteStream(destinationPath));
}

export async function uploadFileToObject(
  filePath: string,
  key: string,
  contentType: string,
): Promise<void> {
  const stream = fs.createReadStream(filePath);
  await workerS3.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: stream,
      ContentType: contentType,
    }),
  );
}

export async function uploadBufferToObject(
  buffer: Buffer,
  key: string,
  contentType: string,
): Promise<void> {
  await workerS3.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: buffer,
      ContentType: contentType,
    }),
  );
}
