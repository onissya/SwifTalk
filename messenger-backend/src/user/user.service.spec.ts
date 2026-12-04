import { PrismaService } from '../prisma.service';
import { UserService } from './user.service';

describe('UserService', () => {
  it('searches public users with a limit and excludes the current user', async () => {
    const users = [
      {
        id: 1,
        username: 'alice',
        name: 'Alice',
        avatarStorageKey: null,
      },
    ];
    const findMany = jest.fn().mockResolvedValue(users);
    const prisma = {
      user: { findMany },
    } as unknown as PrismaService;
    const service = new UserService(prisma);

    await expect(service.search({ q: 'ali' }, 2)).resolves.toEqual([
      { id: 1, username: 'alice', name: 'Alice', avatarUrl: null },
    ]);
    expect(findMany).toHaveBeenCalledWith({
      where: { username: { startsWith: 'ali' }, id: { not: 2 } },
      take: 20,
      orderBy: { username: 'asc' },
      select: {
        id: true,
        username: true,
        name: true,
        avatarStorageKey: true,
      },
    });
  });

  it('replaces only the owner avatar after new metadata is saved', async () => {
    const newKey = '123e4567-e89b-42d3-a456-426614174000.png';
    const oldKey = '123e4567-e89b-42d3-a456-426614174001.jpg';
    const update = jest.fn().mockResolvedValue({
      id: 7,
      email: 'alice@example.test',
      username: 'alice',
      name: 'Alice',
      theme: 'LIGHT',
      notificationsEnabled: true,
      avatarStorageKey: newKey,
    });
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({ avatarStorageKey: oldKey }),
        update,
      },
    } as unknown as PrismaService;
    const storage = {
      validate: jest.fn().mockResolvedValue({
        temporaryPath: '/uploads/.tmp/request',
        sizeBytes: 8,
        mimeType: 'image/png',
        extension: 'png',
      }),
      store: jest.fn().mockResolvedValue(newKey),
      removeStoredImage: jest.fn().mockResolvedValue(undefined),
      removeRequestFiles: jest.fn(),
    };
    const service = new UserService(prisma, storage as never);

    const result = await service.uploadAvatar(7, {
      path: '/uploads/.tmp/request',
      size: 8,
    } as Express.Multer.File);

    expect(update).toHaveBeenCalledWith({
      where: { id: 7 },
      data: {
        avatarStorageKey: newKey,
        avatarMimeType: 'image/png',
        avatarSizeBytes: 8,
      },
      select: {
        id: true,
        email: true,
        username: true,
        name: true,
        theme: true,
        notificationsEnabled: true,
        avatarStorageKey: true,
      },
    });
    expect(storage.removeStoredImage).toHaveBeenCalledWith(oldKey);
    expect(result).toMatchObject({
      username: 'alice',
      avatarUrl: '/users/alice/avatar',
    });
    expect(JSON.stringify(result)).not.toContain('avatarStorageKey');
  });

  it('keeps the previous avatar when metadata replacement fails', async () => {
    const newKey = '123e4567-e89b-42d3-a456-426614174000.webp';
    const update = jest.fn().mockRejectedValue(new Error('database failure'));
    const prisma = {
      user: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ avatarStorageKey: 'old.jpg' }),
        update,
      },
    } as unknown as PrismaService;
    const storage = {
      validate: jest.fn().mockResolvedValue({
        temporaryPath: '/uploads/.tmp/request',
        sizeBytes: 8,
        mimeType: 'image/webp',
        extension: 'webp',
      }),
      store: jest.fn().mockResolvedValue(newKey),
      removeStoredImage: jest.fn(),
      removeRequestFiles: jest.fn(),
    };
    const service = new UserService(prisma, storage as never);

    await expect(
      service.uploadAvatar(7, {
        path: '/uploads/.tmp/request',
        size: 8,
      } as Express.Multer.File),
    ).rejects.toThrow('database failure');
    expect(storage.removeRequestFiles).toHaveBeenCalledWith(
      '/uploads/.tmp/request',
      newKey,
    );
    expect(storage.removeStoredImage).not.toHaveBeenCalled();
  });
});
