// src/users/users.service.ts
import {
  ConflictException,
  Injectable,
  BadRequestException,
  NotFoundException,
  UnsupportedMediaTypeException,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { Prisma, User } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { CreateUserDto } from './dto/create-user.dto';
import { SearchUsersQueryDto } from './dto/search-users-query.dto';
import { UpdateMyProfileDto } from './dto/update-my-profile.dto';
import {
  AttachmentStorageService,
  AllowedImageMime,
} from '../attachments/attachment-storage.service';
import type { Express } from 'express';

const publicUserSelect = {
  id: true,
  username: true,
  name: true,
  avatarStorageKey: true,
} satisfies Prisma.UserSelect;

type SelectedPublicUser = Prisma.UserGetPayload<{
  select: typeof publicUserSelect;
}>;
type PublicUser = Omit<SelectedPublicUser, 'avatarStorageKey'> & {
  avatarUrl: string | null;
};

const selfUserSelect = {
  id: true,
  email: true,
  username: true,
  name: true,
  theme: true,
  notificationsEnabled: true,
  avatarStorageKey: true,
} satisfies Prisma.UserSelect;

@Injectable()
export class UserService {
  constructor(
    private prisma: PrismaService,
    @Optional()
    private readonly storage: AttachmentStorageService = new AttachmentStorageService(),
  ) {}

  private publicProjection<
    T extends { username: string; avatarStorageKey: string | null },
  >(user: T): Omit<T, 'avatarStorageKey'> & { avatarUrl: string | null } {
    const { avatarStorageKey, ...publicUser } = user;
    return {
      ...publicUser,
      avatarUrl: avatarStorageKey
        ? `/users/${encodeURIComponent(user.username)}/avatar`
        : null,
    };
  }

  async findOne(username: string): Promise<User | null> {
    return this.prisma.user.findUnique({
      where: { username },
    });
  }

  async findOwn(id: number) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: selfUserSelect,
    });
    if (!user) throw new NotFoundException('User not found');
    return this.publicProjection(user);
  }

  async search(
    query: SearchUsersQueryDto,
    currentUserId: number,
  ): Promise<PublicUser[]> {
    const users = await this.prisma.user.findMany({
      where: { username: { startsWith: query.q }, id: { not: currentUserId } },
      take: 20,
      orderBy: { username: 'asc' },
      select: publicUserSelect,
    });
    return users.map((user) => this.publicProjection(user));
  }

  async findPublic(username: string): Promise<PublicUser> {
    const user = await this.prisma.user.findUnique({
      where: { username },
      select: publicUserSelect,
    });
    if (!user) throw new NotFoundException('User not found');
    return this.publicProjection(user);
  }

  async updateOwn(id: number, data: UpdateMyProfileDto) {
    if (!Object.keys(data).length)
      throw new BadRequestException('At least one field is required');
    const user = await this.prisma.user.update({
      where: { id },
      data,
      select: selfUserSelect,
    });
    return this.publicProjection(user);
  }

  async getAvatar(username: string) {
    const user = await this.prisma.user.findUnique({
      where: { username },
      select: { avatarStorageKey: true, avatarMimeType: true },
    });
    if (!user?.avatarStorageKey || !user.avatarMimeType) {
      throw new NotFoundException('Avatar not found');
    }
    if (!this.isAllowedMime(user.avatarMimeType)) {
      throw new UnsupportedMediaTypeException('Unsupported image format');
    }
    return {
      mimeType: user.avatarMimeType,
      stream: await this.storage.openReadStream(user.avatarStorageKey),
    };
  }

  async uploadAvatar(userId: number, file: Express.Multer.File) {
    const current = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { avatarStorageKey: true },
    });
    if (!current) throw new NotFoundException('User not found');

    const validated = await this.storage.validate(file);
    let newKey: string | undefined;
    try {
      newKey = await this.storage.store(validated);
      const updated = await this.prisma.user.update({
        where: { id: userId },
        data: {
          avatarStorageKey: newKey,
          avatarMimeType: validated.mimeType,
          avatarSizeBytes: validated.sizeBytes,
        },
        select: selfUserSelect,
      });
      if (current.avatarStorageKey) {
        await this.storage
          .removeStoredImage(current.avatarStorageKey)
          .catch(() => undefined);
      }
      return this.publicProjection(updated);
    } catch (error) {
      if (newKey)
        await this.storage.removeRequestFiles(validated.temporaryPath, newKey);
      else await this.storage.removeRequestFiles(validated.temporaryPath);
      throw error;
    }
  }

  async removeAvatar(userId: number) {
    const current = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { avatarStorageKey: true },
    });
    if (!current) throw new NotFoundException('User not found');
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: {
        avatarStorageKey: null,
        avatarMimeType: null,
        avatarSizeBytes: null,
      },
      select: selfUserSelect,
    });
    if (current.avatarStorageKey) {
      await this.storage
        .removeStoredImage(current.avatarStorageKey)
        .catch(() => undefined);
    }
    return this.publicProjection(updated);
  }

  private isAllowedMime(mimeType: string): mimeType is AllowedImageMime {
    return ['image/jpeg', 'image/png', 'image/webp'].includes(mimeType);
  }

  async create(data: CreateUserDto): Promise<PublicUser> {
    const hashedPassword = await bcrypt.hash(data.password, 10);
    try {
      const user = await this.prisma.user.create({
        data: {
          email: data.email,
          username: data.username,
          name: data.name,
          password: hashedPassword,
        },
        select: publicUserSelect,
      });
      return this.publicProjection(user);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Email or username already exists');
      }
      throw error;
    }
  }
}
