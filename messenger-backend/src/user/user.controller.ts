// src/users/users.controller.ts
import {
  Body,
  Controller,
  Get,
  Patch,
  Param,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { UserService } from './user.service';
import { SearchUsersQueryDto } from './dto/search-users-query.dto';
import { UpdateMyProfileDto } from './dto/update-my-profile.dto';
import { Request } from 'express';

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
  @Get(':username')
  profile(@Param('username') username: string) {
    return this.userService.findPublic(username);
  }
}
