import {
  BadRequestException,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  OnModuleInit,
  Optional,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { constants as fsConstants, createReadStream } from 'node:fs';
import {
  chmod,
  copyFile,
  mkdir,
  readFile,
  readdir,
  stat,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import { ReadStream } from 'node:fs';
import { once } from 'node:events';
import sharp from 'sharp';

export const MAX_IMAGE_BYTES = 10_000_000;
export const MAX_IMAGE_PIXELS = 8_000_000;
const MAX_IMAGE_DIMENSION = 8192;
export type AllowedImageMime = 'image/jpeg' | 'image/png' | 'image/webp';
export type ValidatedImageUpload = {
  temporaryPath: string;
  sizeBytes: number;
  mimeType: AllowedImageMime;
  extension: 'jpg' | 'png' | 'webp';
};

const KEY_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|webp)$/i;

@Injectable()
export class AttachmentStorageService implements OnModuleInit {
  readonly root: string;
  readonly temporaryDirectory: string;

  constructor(
    @Optional()
    @Inject('UPLOAD_STORAGE_DIR')
    root = process.env.UPLOAD_STORAGE_DIR || '/app/uploads',
  ) {
    if (!isAbsolute(root)) {
      throw new Error('Image storage directory must be absolute');
    }
    this.root = resolve(root);
    this.temporaryDirectory = join(this.root, '.tmp');
  }

  async onModuleInit(): Promise<void> {
    try {
      await mkdir(this.root, { recursive: true, mode: 0o700 });
      await mkdir(this.temporaryDirectory, { recursive: true, mode: 0o700 });
      await chmod(this.root, 0o700);
      await chmod(this.temporaryDirectory, 0o700);
      const staged = await readdir(this.temporaryDirectory);
      await Promise.all(
        staged
          .filter((name) => /^[0-9a-f-]{36}$/i.test(name))
          .map((name) =>
            unlink(join(this.temporaryDirectory, name)).catch(() => undefined),
          ),
      );
    } catch {
      throw new InternalServerErrorException('Image storage unavailable');
    }
  }

  async validate(file: Express.Multer.File): Promise<ValidatedImageUpload> {
    const temporaryPath = file?.path;
    if (!temporaryPath || !this.isTemporaryPath(temporaryPath)) {
      throw new BadRequestException('Image file is required');
    }
    try {
      const details = await stat(temporaryPath);
      if (!details.isFile() || details.size !== file.size || details.size < 1) {
        throw new BadRequestException('Invalid image file');
      }
      if (details.size > MAX_IMAGE_BYTES) {
        throw new PayloadTooLargeException('Image is too large');
      }
      const input = await readFile(temporaryPath);
      const signature = input.subarray(0, 12);
      let mimeType: AllowedImageMime;
      let extension: ValidatedImageUpload['extension'];
      if (
        signature.length >= 3 &&
        signature[0] === 0xff &&
        signature[1] === 0xd8 &&
        signature[2] === 0xff
      ) {
        mimeType = 'image/jpeg';
        extension = 'jpg';
      } else if (
        signature.length >= 8 &&
        signature
          .subarray(0, 8)
          .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
      ) {
        mimeType = 'image/png';
        extension = 'png';
      } else if (
        signature.length >= 12 &&
        signature.toString('ascii', 0, 4) === 'RIFF' &&
        signature.toString('ascii', 8, 12) === 'WEBP'
      ) {
        mimeType = 'image/webp';
        extension = 'webp';
      } else {
        throw new UnsupportedMediaTypeException('Unsupported image format');
      }

      let normalized: Buffer;
      try {
        // Read dimensions before pixel decoding so oversized images can be rejected safely.
        const metadata = await sharp(input, {
          failOn: 'error',
          limitInputPixels: false,
          animated: false,
        }).metadata();
        const expectedFormat = extension === 'jpg' ? 'jpeg' : extension;
        if (metadata.format !== expectedFormat) {
          throw new UnsupportedMediaTypeException('Invalid image file');
        }
        if (!metadata.width || !metadata.height) {
          throw new UnsupportedMediaTypeException('Invalid image file');
        }
        if (
          metadata.width > MAX_IMAGE_DIMENSION ||
          metadata.height > MAX_IMAGE_DIMENSION ||
          metadata.width * metadata.height > MAX_IMAGE_PIXELS
        ) {
          throw new PayloadTooLargeException('Image dimensions are too large');
        }
        normalized = await sharp(input, {
          failOn: 'error',
          limitInputPixels: MAX_IMAGE_PIXELS,
          animated: false,
        })
          .rotate()
          .toFormat(expectedFormat)
          .toBuffer();
      } catch (error) {
        if (
          error instanceof PayloadTooLargeException ||
          error instanceof UnsupportedMediaTypeException
        ) {
          throw error;
        }
        throw new UnsupportedMediaTypeException('Invalid image file');
      }
      if (normalized.length > MAX_IMAGE_BYTES) {
        throw new PayloadTooLargeException('Image is too large');
      }
      await writeFile(temporaryPath, normalized);
      return {
        temporaryPath,
        sizeBytes: normalized.length,
        mimeType,
        extension,
      };
    } catch (error) {
      await this.removeRequestFiles(temporaryPath);
      if (
        error instanceof BadRequestException ||
        error instanceof PayloadTooLargeException ||
        error instanceof UnsupportedMediaTypeException
      ) {
        throw error;
      }
      throw new InternalServerErrorException('Image storage unavailable');
    }
  }

  async store(upload: ValidatedImageUpload): Promise<string> {
    if (!this.isTemporaryPath(upload.temporaryPath)) {
      throw new InternalServerErrorException('Image storage unavailable');
    }
    const storageKey = this.createStorageKey(upload.extension);
    const destination = this.resolveKey(storageKey);
    try {
      await copyFile(
        upload.temporaryPath,
        destination,
        fsConstants.COPYFILE_EXCL,
      );
      await unlink(upload.temporaryPath);
      return storageKey;
    } catch (error) {
      const keyWasAlreadyOccupied =
        (error as NodeJS.ErrnoException).code === 'EEXIST';
      await this.removeRequestFiles(
        upload.temporaryPath,
        keyWasAlreadyOccupied ? undefined : storageKey,
      );
      throw new InternalServerErrorException('Image storage unavailable');
    }
  }

  private createStorageKey(
    extension: ValidatedImageUpload['extension'],
  ): string {
    return `${randomUUID()}.${extension}`;
  }

  async openReadStream(storageKey: string): Promise<ReadStream> {
    const filePath = this.resolveKey(storageKey);
    const stream = createReadStream(filePath);
    try {
      await once(stream, 'open');
      return stream;
    } catch (error) {
      stream.destroy();
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new NotFoundException('Image not found');
      }
      throw new InternalServerErrorException('Image storage unavailable');
    }
  }

  async removeRequestFiles(
    temporaryPath: string,
    storageKey?: string,
  ): Promise<void> {
    if (this.isTemporaryPath(temporaryPath)) {
      await unlink(temporaryPath).catch(() => undefined);
    }
    if (storageKey && KEY_PATTERN.test(storageKey)) {
      await unlink(this.resolveKey(storageKey)).catch(() => undefined);
    }
  }

  async removeStoredImage(storageKey: string): Promise<void> {
    const path = this.resolveKey(storageKey);
    try {
      await unlink(path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw new InternalServerErrorException('Image storage unavailable');
      }
    }
  }

  private isTemporaryPath(filePath: string): boolean {
    return (
      isAbsolute(filePath) &&
      dirname(resolve(filePath)) === this.temporaryDirectory &&
      /^[0-9a-f-]{36}$/i.test(basename(filePath))
    );
  }

  private resolveKey(storageKey: string): string {
    if (!KEY_PATTERN.test(storageKey)) {
      throw new InternalServerErrorException('Image storage unavailable');
    }
    const filePath = resolve(this.root, storageKey);
    if (!filePath.startsWith(`${this.root}${sep}`)) {
      throw new InternalServerErrorException('Image storage unavailable');
    }
    return filePath;
  }
}
