// src/users/users.controller.ts
import {
  Body,
  Controller,
  Get,
  Patch,
  Param,
  Delete,
  Post,
  Res,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseFilters,
  UseInterceptors,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { FileInterceptor } from '@nestjs/platform-express';
import { UserService } from './user.service';
import { SearchUsersQueryDto } from './dto/search-users-query.dto';
import { UpdateMyProfileDto } from './dto/update-my-profile.dto';
import { Request, Response } from 'express';
import { imageUploadOptions } from '../attachments/multer-options';
import { MulterExceptionFilter } from '../messages/multer-exception.filter';
import type { Express } from 'express';

@Controller('users')
export class UserController {
  constructor(private readonly userService: UserService) {}

  @UseGuards(AuthGuard('jwt'))
  @Get('search')
  search(
    @Query() query: SearchUsersQueryDto,
    @Req() request: Request & { user: { userId: number } },
  ) {
    return this.userService.search(query, request.user.userId);
  }

  @UseGuards(AuthGuard('jwt'))
  @Patch('me')
  updateOwn(
    @Body() body: UpdateMyProfileDto,
    @Req() request: Request & { user: { userId: number } },
  ) {
    return this.userService.updateOwn(request.user.userId, body);
  }

  @UseGuards(AuthGuard('jwt'))
  @UseFilters(MulterExceptionFilter)
  @UseInterceptors(FileInterceptor('file', imageUploadOptions))
  @Post('me/avatar')
  uploadAvatar(
    @Req() request: Request & { user: { userId: number } },
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.userService.uploadAvatar(request.user.userId, file);
  }

  @UseGuards(AuthGuard('jwt'))
  @Delete('me/avatar')
  removeAvatar(@Req() request: Request & { user: { userId: number } }) {
    return this.userService.removeAvatar(request.user.userId);
  }

  @UseGuards(AuthGuard('jwt'))
  @Get(':username/avatar')
  async avatar(@Param('username') username: string, @Res() response: Response) {
    const avatar = await this.userService.getAvatar(username);
    response.set({
      'Content-Type': avatar.mimeType,
      'Content-Disposition': 'inline',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    });
    avatar.stream.on('error', () => response.destroy());
    avatar.stream.pipe(response);
  }

  @UseGuards(AuthGuard('jwt'))
  @Get(':username')
  profile(@Param('username') username: string) {
    return this.userService.findPublic(username);
  }
}
