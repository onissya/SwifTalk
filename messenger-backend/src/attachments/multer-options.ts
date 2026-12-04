import { diskStorage } from 'multer';
import { randomUUID } from 'node:crypto';
import { isAbsolute, join, resolve } from 'node:path';
import { MAX_IMAGE_BYTES } from './attachment-storage.service';

const configuredRoot = process.env.UPLOAD_STORAGE_DIR || '/app/uploads';
if (!isAbsolute(configuredRoot)) {
  throw new Error('Image storage directory must be absolute');
}

export const imageUploadOptions = {
  storage: diskStorage({
    destination: join(resolve(configuredRoot), '.tmp'),
    filename: (_request, _file, callback) => callback(null, randomUUID()),
  }),
  limits: {
    fileSize: MAX_IMAGE_BYTES,
    files: 1,
    fields: 0,
    parts: 1,
    headerPairs: 100,
  },
};
