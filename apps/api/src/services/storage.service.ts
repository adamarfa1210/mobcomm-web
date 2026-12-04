import { StoredMediaResultSchema, type StoredMediaResult } from '@mobcomm/shared';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

export const ALLOWED_MEDIA_FOLDERS = new Set([
  'general',
  'avatars',
  'proker-covers',
  'proker-tasks',
  'finance-proofs',
  'news-covers',
  'cms',
  'attendance-selfies',
] as const);

export const MAX_MEDIA_UPLOAD_BYTES = 5 * 1024 * 1024;
export const MAX_MEDIA_INPUT_PIXELS = 25_000_000;
const STORED_WEBP_PATH_REGEX = /^([a-z0-9-]+)\/([a-f0-9-]+)\.webp$/i;

export interface StorageAdapter {
  save(relativePath: string, buffer: Buffer): Promise<string>;
  read(relativePath: string): Promise<Buffer>;
  delete(relativePath: string): Promise<void>;
  exists(relativePath: string): Promise<boolean>;
}

export class LocalDiskStorageAdapter implements StorageAdapter {
  private readonly baseDir: string;

  constructor(baseDir: string = process.env.STORAGE_LOCAL_DIR ?? './uploads') {
    this.baseDir = path.resolve(baseDir);
  }

  private resolveSafePath(relativePath: string): string {
    if (!relativePath || relativePath.includes('\0') || path.isAbsolute(relativePath)) {
      throw new Error('Invalid storage path traversal attempt');
    }
    const fullPath = path.resolve(this.baseDir, relativePath);
    const rel = path.relative(this.baseDir, fullPath);
    if (!rel || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
      throw new Error('Invalid storage path traversal attempt');
    }
    return fullPath;
  }

  async save(relativePath: string, buffer: Buffer): Promise<string> {
    const fullPath = this.resolveSafePath(relativePath);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, buffer);
    return fullPath;
  }

  async read(relativePath: string): Promise<Buffer> {
    const fullPath = this.resolveSafePath(relativePath);
    return fs.readFile(fullPath);
  }

  async delete(relativePath: string): Promise<void> {
    const fullPath = this.resolveSafePath(relativePath);
    await fs.rm(fullPath, { force: true });
  }

  async exists(relativePath: string): Promise<boolean> {
    const fullPath = this.resolveSafePath(relativePath);
    try {
      await fs.access(fullPath);
      return true;
    } catch {
      return false;
    }
  }
}

export interface ProcessWebpOptions {
  folder?: string;
  maxWidth?: number;
  maxHeight?: number;
  quality?: number;
  aspectRatio16x9?: boolean;
}

export class MediaStorageService {
  private readonly adapter: StorageAdapter;

  constructor(adapter: StorageAdapter = new LocalDiskStorageAdapter()) {
    this.adapter = adapter;
  }

  async storeAsWebp(
    inputBuffer: Buffer,
    options: ProcessWebpOptions = {}
  ): Promise<StoredMediaResult> {
    if (!inputBuffer || inputBuffer.byteLength === 0) {
      throw new Error('Input image buffer cannot be empty');
    }
    if (inputBuffer.byteLength > MAX_MEDIA_UPLOAD_BYTES) {
      throw new Error('Ukuran file gambar maksimal 5 MB');
    }

    const folder = options.folder ?? 'general';
    if (!ALLOWED_MEDIA_FOLDERS.has(folder as never)) {
      throw new Error('Folder media tidak diizinkan');
    }
    const quality = options.quality ?? 82;
    let pipeline = sharp(inputBuffer, {
      limitInputPixels: MAX_MEDIA_INPUT_PIXELS,
    }).rotate();

    const metadata = await pipeline.metadata();
    if (!metadata.width || !metadata.height) {
      throw new Error('Invalid or unsupported image buffer');
    }
    if (metadata.width * metadata.height > MAX_MEDIA_INPUT_PIXELS) {
      throw new Error('Resolusi gambar melebihi batas maksimal 25 megapiksel');
    }

    if (options.aspectRatio16x9) {
      const targetWidth = options.maxWidth ?? 1280;
      const targetHeight = Math.round((targetWidth * 9) / 16);
      pipeline = pipeline.resize(targetWidth, targetHeight, {
        fit: 'cover',
        position: 'center',
      });
    } else if (options.maxWidth || options.maxHeight) {
      pipeline = pipeline.resize(options.maxWidth, options.maxHeight, {
        fit: 'inside',
        withoutEnlargement: true,
      });
    }

    const { data, info } = await pipeline
      .webp({ quality })
      .toBuffer({ resolveWithObject: true });

    const fileName = `${crypto.randomUUID()}.webp`;
    const relativePath = path.posix.join(folder, fileName);
    await this.adapter.save(relativePath, data);

    return StoredMediaResultSchema.parse({
      fileName,
      relativePath,
      publicUrl: `/uploads/${relativePath}`,
      mimeType: 'image/webp',
      width: info.width,
      height: info.height,
      sizeBytes: info.size,
    });
  }

  async readStoredWebp(relativePath: string): Promise<Buffer | null> {
    const match = relativePath.match(STORED_WEBP_PATH_REGEX);
    if (!match?.[1] || !ALLOWED_MEDIA_FOLDERS.has(match[1] as never)) {
      return null;
    }
    try {
      return await this.adapter.read(relativePath);
    } catch {
      return null;
    }
  }
}
