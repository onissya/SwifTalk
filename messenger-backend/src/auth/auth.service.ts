import { Injectable } from '@nestjs/common';
import { UserService } from '../user/user.service';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { User } from '@prisma/client';
import { isPasswordWithinBcryptLimit } from './password-policy';

@Injectable()
export class AuthService {
  constructor(
    private userService: UserService,
    private jwtService: JwtService,
  ) {}

  async validateUser(
    username: string,
    pass: string,
  ): Promise<Pick<User, 'id' | 'email' | 'username' | 'name'> | null> {
    if (!isPasswordWithinBcryptLimit(pass)) return null;

    const user = await this.userService.findOne(username);
    if (!user) return null;

    const isMatch = await bcrypt.compare(pass, user.password);

    if (!isMatch) return null;

    return {
      id: user.id,
      email: user.email,
      username: user.username,
      name: user.name,
    };
  }

  createSessionToken(user: Pick<User, 'id' | 'username'>): string {
    return this.jwtService.sign({ username: user.username, sub: user.id });
  }
}
