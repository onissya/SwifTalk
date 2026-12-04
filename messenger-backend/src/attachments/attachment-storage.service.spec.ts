import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { AttachmentStorageService } from './attachment-storage.service';

describe('AttachmentStorageService', () => {
  let root: string;
  let storage: AttachmentStorageService;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'swiftalk-uploads-'));
    storage = new AttachmentStorageService(root);
    await storage.onModuleInit();
  });

  afterEach(async () => rm(root, { recursive: true, force: true }));

  async function staged(bytes: Buffer, originalname = 'untrusted.svg') {
    const filePath = join(
      storage.temporaryDirectory,
      '123e4567-e89b-42d3-a456-426614174000',
    );
    await writeFile(filePath, bytes);
    return {
      path: filePath,
      size: bytes.length,
      originalname,
      mimetype: 'image/svg+xml',
      fieldname: 'file',
      encoding: '7bit',
      destination: storage.temporaryDirectory,
      filename: 'ignored',
      buffer: bytes,
      stream: undefined,
    } as unknown as Express.Multer.File;
  }

  async function imageBytes(
    format: 'jpeg' | 'png' | 'webp',
    width = 1,
    height = 1,
  ) {
    return sharp({
      create: {
        width,
        height,
        channels: 3,
        background: { r: 40, g: 80, b: 120 },
      },
    })
      .toFormat(format)
      .toBuffer();
  }

  it.each([
    { format: 'jpeg' as const, mimeType: 'image/jpeg', extension: 'jpg' },
    { format: 'png' as const, mimeType: 'image/png', extension: 'png' },
    { format: 'webp' as const, mimeType: 'image/webp', extension: 'webp' },
  ])(
    'decodes and normalizes $format images',
    async ({ format, mimeType, extension }) => {
      const bytes = await imageBytes(format);
      const upload = await storage.validate(await staged(bytes));
      expect(upload).toMatchObject({
        mimeType,
        extension,
      });
      const normalized = await readFile(upload.temporaryPath);
      const metadata = await sharp(normalized).metadata();
      expect(metadata).toMatchObject({ format, width: 1, height: 1 });
      expect(upload.sizeBytes).toBe(normalized.length);
    },
  );

  it('rejects a staged upload one byte above the byte cap before decoding', async () => {
    const oversized = Buffer.alloc(10_000_001);
    Buffer.from([0xff, 0xd8, 0xff]).copy(oversized);
    const rejectedFile = await staged(oversized);
    await expect(storage.validate(rejectedFile)).rejects.toThrow(
      'Image is too large',
    );
    await expect(readFile(rejectedFile.path)).rejects.toMatchObject({
      code: 'ENOENT',
    });
  });

  it('rejects valid images above the decoded pixel cap and removes the staged file', async () => {
    const tooManyPixels = await imageBytes('png', 3000, 3000);
    const file = await staged(tooManyPixels);

    await expect(storage.validate(file)).rejects.toThrow(
      'Image dimensions are too large',
    );
    await expect(readFile(file.path)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('rejects an image above the side limit even when its pixel count is allowed', async () => {
    const tooWide = await imageBytes('png', 8193, 1);
    const file = await staged(tooWide);

    await expect(storage.validate(file)).rejects.toThrow(
      'Image dimensions are too large',
    );
    await expect(readFile(file.path)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('removes source EXIF metadata when normalizing JPEGs', async () => {
    const source = await sharp({
      create: {
        width: 1,
        height: 1,
        channels: 3,
        background: { r: 40, g: 80, b: 120 },
      },
    })
      .jpeg()
      .withExif({ IFD0: { Make: 'SwiftTalk test camera' } })
      .toBuffer();
    expect((await sharp(source).metadata()).exif).toBeDefined();

    const upload = await storage.validate(await staged(source));
    const normalized = await readFile(upload.temporaryPath);
    expect((await sharp(normalized).metadata()).exif).toBeUndefined();
  });

  it.each([
    Buffer.from([0xff, 0xd8, 0xff, 0x00]),
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.from('RIFFxxxxWEBP'),
  ])(
    'rejects truncated image data and removes the staged file',
    async (bytes) => {
      const file = await staged(bytes);
      await expect(storage.validate(file)).rejects.toThrow(
        'Invalid image file',
      );
      await expect(readFile(file.path)).rejects.toMatchObject({
        code: 'ENOENT',
      });
    },
  );

  it.each([Buffer.from('<svg/>'), Buffer.from('text')])(
    'rejects unsupported data and removes the staged file',
    async (bytes) => {
      const file = await staged(bytes);
      await expect(storage.validate(file)).rejects.toThrow(
        'Unsupported image format',
      );
      await expect(readFile(file.path)).rejects.toMatchObject({
        code: 'ENOENT',
      });
    },
  );

  it('uses a generated canonical key instead of the supplied filename', async () => {
    const file = await staged(await imageBytes('jpeg'), '../../secret.svg');
    const upload = await storage.validate(file);
    const key = await storage.store(upload);
    expect(key).toMatch(/^[0-9a-f-]{36}\.jpg$/i);
    expect(key).not.toContain('secret');
    expect(
      (await readdir(root)).filter((name) => name.endsWith('.jpg')),
    ).toEqual([key]);
  });

  it('does not remove an existing file when a generated key collides', async () => {
    const key = '123e4567-e89b-42d3-a456-426614174000.jpg';
    const existingPath = join(root, key);
    await writeFile(existingPath, 'pre-existing');
    const file = await staged(await imageBytes('jpeg'));
    const upload = await storage.validate(file);
    jest
      .spyOn(
        storage as unknown as {
          createStorageKey: (extension: string) => string;
        },
        'createStorageKey',
      )
      .mockReturnValue(key);

    await expect(storage.store(upload)).rejects.toThrow(
      'Image storage unavailable',
    );
    expect(await readFile(existingPath, 'utf8')).toBe('pre-existing');
    await expect(readFile(file.path)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('rejects path-like storage keys without touching outside files', async () => {
    await expect(storage.openReadStream('../outside.png')).rejects.toThrow(
      'Image storage unavailable',
    );
    await expect(storage.removeStoredImage('../outside.png')).rejects.toThrow(
      'Image storage unavailable',
    );
  });

  it('removes only the supplied generated key', async () => {
    const own = '123e4567-e89b-42d3-a456-426614174000.png';
    const other = '123e4567-e89b-42d3-a456-426614174001.png';
    await writeFile(join(root, own), 'own');
    await writeFile(join(root, other), 'other');
    await storage.removeStoredImage(own);
    await expect(readFile(join(root, own))).rejects.toMatchObject({
      code: 'ENOENT',
    });
    expect(await readFile(join(root, other), 'utf8')).toBe('other');
  });
});
