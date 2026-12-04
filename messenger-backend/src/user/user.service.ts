// src/users/users.service.ts
import {
  ConflictException,
  Injectable,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { Prisma, User } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { CreateUserDto } from './dto/create-user.dto';
import { SearchUsersQueryDto } from './dto/search-users-query.dto';
import { UpdateMyProfileDto } from './dto/update-my-profile.dto';

const publicUserSelect = {
  id: true,
  username: true,
  name: true,
} satisfies Prisma.UserSelect;

type PublicUser = Prisma.UserGetPayload<{ select: typeof publicUserSelect }>;

const selfUserSelect = {
  id: true,
  email: true,
  username: true,
  name: true,
  theme: true,
  notificationsEnabled: true,
} satisfies Prisma.UserSelect;

@Injectable()
export class UserService {
  constructor(private prisma: PrismaService) {}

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
    return user;
  }

  async search(
    query: SearchUsersQueryDto,
    currentUserId: number,
  ): Promise<PublicUser[]> {
    return this.prisma.user.findMany({
      where: { username: { startsWith: query.q }, id: { not: currentUserId } },
      take: 20,
      orderBy: { username: 'asc' },
      select: publicUserSelect,
    });
  }

  async findPublic(username: string): Promise<PublicUser> {
    const user = await this.prisma.user.findUnique({
      where: { username },
      select: publicUserSelect,
    });
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  async updateOwn(id: number, data: UpdateMyProfileDto) {
    if (!Object.keys(data).length)
      throw new BadRequestException('At least one field is required');
    return this.prisma.user.update({
      where: { id },
      data,
      select: selfUserSelect,
    });
  }

  async create(data: CreateUserDto): Promise<PublicUser> {
    const hashedPassword = await bcrypt.hash(data.password, 10);
    try {
      return await this.prisma.user.create({
        data: {
          email: data.email,
          username: data.username,
          name: data.name,
          password: hashedPassword,
        },
        select: publicUserSelect,
      });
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
