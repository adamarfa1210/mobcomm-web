import { StoredMediaResultSchema, type StoredMediaResult } from '@mobcomm/shared';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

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
    const normalized = path.normalize(relativePath).replace(/^(\.\.(\/|\\|$))+/, '');
    const fullPath = path.resolve(this.baseDir, normalized);
    if (!fullPath.startsWith(this.baseDir)) {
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

    const folder = options.folder ?? 'general';
    const quality = options.quality ?? 82;
    let pipeline = sharp(inputBuffer).rotate();

    const metadata = await pipeline.metadata();
    if (!metadata.width || !metadata.height) {
      throw new Error('Invalid or unsupported image buffer');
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
}
