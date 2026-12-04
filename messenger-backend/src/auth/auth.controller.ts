import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { UserService } from '../user/user.service';
import { AuthService } from './auth.service';
import { AuthGuard } from '@nestjs/passport';
import { CreateUserDto } from '../user/dto/create-user.dto';
import { ThrottlerGuard } from '@nestjs/throttler';
import { User } from '@prisma/client';
import { Request as ExpressRequest } from 'express';
import { Response } from 'express';
import { CsrfService } from '../common/csrf/csrf.service';
import { ConfigService } from '@nestjs/config';
import { setAuthCookie, clearAuthCookie } from './auth-cookie';
import { RealtimeService } from '../realtime/realtime.service';

type AuthenticatedRequest = ExpressRequest & {
  user: Pick<User, 'id' | 'username'>;
};

@Controller('auth')
export class AuthController {
  constructor(
    private readonly userService: UserService,
    private readonly authService: AuthService,
    private readonly csrfService: CsrfService,
    private readonly config: ConfigService,
    private readonly realtimeService: RealtimeService,
  ) {}

  @Get('csrf')
  issueCsrf(
    @Req() request: ExpressRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.csrfService.issue(request, response);
  }

  @UseGuards(ThrottlerGuard)
  @Post('register')
  async register(@Body() createUserDto: CreateUserDto) {
    return this.userService.create(createUserDto);
  }

  @UseGuards(ThrottlerGuard, AuthGuard('local'))
  @HttpCode(200)
  @Post('login')
  async login(
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const token = this.authService.createSessionToken(req.user);
    setAuthCookie(
      response,
      token,
      this.config.getOrThrow<boolean>('AUTH_COOKIE_SECURE'),
    );
    return this.userService.findOwn(req.user.id);
  }

  @UseGuards(AuthGuard('jwt'))
  @HttpCode(204)
  @Post('logout')
  logout(
    @Req() request: ExpressRequest & { user: { userId: number } },
    @Res({ passthrough: true }) response: Response,
  ) {
    this.realtimeService.disconnectUser(request.user.userId);
    clearAuthCookie(
      response,
      this.config.getOrThrow<boolean>('AUTH_COOKIE_SECURE'),
    );
  }

  @UseGuards(AuthGuard('jwt'))
  @Get('me')
  me(@Req() req: ExpressRequest & { user: { userId: number } }) {
    return this.userService.findOwn(req.user.userId);
  }
}
