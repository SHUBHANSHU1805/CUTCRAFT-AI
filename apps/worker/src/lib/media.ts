import { spawn } from 'node:child_process';
import fs from 'node:fs';
import type { AssetMetadataDTO, AssetStreamInfo } from '@cutcraft/shared';

const FFMPEG_PATH = process.env.FFMPEG_PATH || 'ffmpeg';
const FFPROBE_PATH = process.env.FFPROBE_PATH || 'ffprobe';
const PROXY_HEIGHT = Number(process.env.PROXY_HEIGHT || 720);

interface RawFFprobeOutput {
  format?: {
    duration?: string;
    bit_rate?: string;
    format_name?: string;
  };
  streams?: Array<{
    index: number;
    codec_type?: string;
    codec_name?: string;
    width?: number;
    height?: number;
    avg_frame_rate?: string;
    r_frame_rate?: string;
    sample_rate?: string;
    channels?: number;
    bit_rate?: string;
  }>;
}

export function parseFrameRate(raw?: string): number | null {
  if (!raw || raw === '0/0') return null;
  const parts = raw.split('/');
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (den > 0 && Number.isFinite(num) && Number.isFinite(den)) {
      return Math.round((num / den) * 100) / 100;
    }
  }
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) / 100 : null;
}

export function parseFFprobeOutput(data: RawFFprobeOutput): AssetMetadataDTO {
  const rawStreams = data.streams ?? [];
  const streams: AssetStreamInfo[] = rawStreams.map((s) => {
    const codecType =
      s.codec_type === 'video' ||
      s.codec_type === 'audio' ||
      s.codec_type === 'subtitle' ||
      s.codec_type === 'data'
        ? s.codec_type
        : 'other';

    return {
      index: s.index,
      codecType,
      codecName: s.codec_name ?? null,
      width: s.width ?? null,
      height: s.height ?? null,
      frameRate: parseFrameRate(s.avg_frame_rate || s.r_frame_rate),
      sampleRate: s.sample_rate ? Number(s.sample_rate) : null,
      channels: s.channels ?? null,
      bitRate: s.bit_rate ? Number(s.bit_rate) : null,
    };
  });

  const videoStream = streams.find((s) => s.codecType === 'video');
  const audioStream = streams.find((s) => s.codecType === 'audio');
  const duration = data.format?.duration ? Number(data.format.duration) : null;
  const bitRate = data.format?.bit_rate ? Number(data.format.bit_rate) : null;

  return {
    duration: duration !== null && Number.isFinite(duration) ? Math.round(duration * 1000) / 1000 : null,
    width: videoStream?.width ?? null,
    height: videoStream?.height ?? null,
    frameRate: videoStream?.frameRate ?? null,
    videoCodec: videoStream?.codecName ?? null,
    audioCodec: audioStream?.codecName ?? null,
    bitRate: bitRate !== null && Number.isFinite(bitRate) ? bitRate : null,
    containerFormat: data.format?.format_name ?? null,
    hasAudio: Boolean(audioStream),
    hasVideo: Boolean(videoStream),
    streams,
  };
}

export function computeWaveformPeaks(pcm16Buffer: Buffer, bucketCount = 200): number[] {
  const sampleCount = Math.floor(pcm16Buffer.length / 2);
  if (sampleCount === 0) return [];
  const count = Math.min(bucketCount, sampleCount);
  const blockSize = Math.max(1, Math.floor(sampleCount / count));
  const peaks: number[] = [];

  for (let i = 0; i < count; i++) {
    const start = i * blockSize;
    const end = Math.min(sampleCount, start + blockSize);
    let maxAbs = 0;
    for (let j = start; j < end; j++) {
      const sample = Math.abs(pcm16Buffer.readInt16LE(j * 2)) / 32768;
      if (sample > maxAbs) maxAbs = sample;
    }
    peaks.push(Math.round(maxAbs * 1000) / 1000);
  }
  return peaks;
}

function runBinary(bin: string, args: string[], timeoutMs = 120_000): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`${bin} timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    child.stdout.on('data', (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk);
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(new Error(`Failed to execute ${bin}: ${err.message}`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        reject(new Error(`${bin} exited with code ${code}: ${stderr.slice(-500)}`));
        return;
      }
      resolve({ stdout, stderr });
    });
  });
}

export async function probeMediaFile(inputPath: string): Promise<AssetMetadataDTO> {
  const { stdout } = await runBinary(FFPROBE_PATH, [
    '-v',
    'error',
    '-print_format',
    'json',
    '-show_format',
    '-show_streams',
    inputPath,
  ]);
  const parsed = JSON.parse(stdout) as RawFFprobeOutput;
  return parseFFprobeOutput(parsed);
}

export async function generateThumbnail(
  inputPath: string,
  outputPath: string,
  atSeconds = 1,
): Promise<void> {
  await runBinary(FFMPEG_PATH, [
    '-y',
    '-ss',
    String(Math.max(0, atSeconds)),
    '-i',
    inputPath,
    '-frames:v',
    '1',
    '-vf',
    'scale=640:-2',
    '-q:v',
    '4',
    outputPath,
  ]);
}

export async function generateContactSheet(
  inputPath: string,
  outputPath: string,
  durationSeconds: number,
): Promise<void> {
  const fps = durationSeconds > 0 ? Math.max(0.05, 9 / durationSeconds) : 1;
  await runBinary(FFMPEG_PATH, [
    '-y',
    '-i',
    inputPath,
    '-vf',
    `fps=${fps.toFixed(4)},scale=320:-2,tile=3x3`,
    '-frames:v',
    '1',
    '-q:v',
    '5',
    outputPath,
  ]);
}

export async function extractWaveformJson(inputPath: string, outputPcmPath: string): Promise<Buffer> {
  await runBinary(FFMPEG_PATH, [
    '-y',
    '-i',
    inputPath,
    '-ac',
    '1',
    '-ar',
    '8000',
    '-f',
    's16le',
    outputPcmPath,
  ]);
  const pcmBuffer = await fs.promises.readFile(outputPcmPath);
  const peaks = computeWaveformPeaks(pcmBuffer, 240);
  return Buffer.from(JSON.stringify({ peaks, sampleCount: peaks.length }));
}

export async function generateProxyVideo(
  inputPath: string,
  outputPath: string,
  durationSeconds: number | null,
  onProgress?: (percent: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const args = [
      '-y',
      '-i',
      inputPath,
      '-vf',
      `scale=-2:${PROXY_HEIGHT}`,
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '28',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-movflags',
      '+faststart',
      '-progress',
      'pipe:1',
      '-nostats',
      outputPath,
    ];

    const child = spawn(FFMPEG_PATH, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`FFmpeg proxy generation timed out`));
    }, 600_000);

    child.stdout.on('data', (chunk) => {
      if (!durationSeconds || durationSeconds <= 0 || !onProgress) return;
      const text = String(chunk);
      const match = /out_time_us=(\d+)/.exec(text);
      if (match) {
        const currentSec = Number(match[1]) / 1_000_000;
        const pct = Math.min(99, Math.max(0, Math.round((currentSec / durationSeconds) * 100)));
        onProgress(pct);
      }
    });
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk);
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(new Error(`Failed to execute FFmpeg: ${err.message}`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        reject(new Error(`FFmpeg proxy exited with code ${code}: ${stderr.slice(-500)}`));
        return;
      }
      onProgress?.(100);
      resolve();
    });
  });
}
