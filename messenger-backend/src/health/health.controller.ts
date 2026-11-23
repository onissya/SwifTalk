import { Controller, Get, Res } from '@nestjs/common';
import { Response } from 'express';
import { HealthService } from './health.service';

@Controller('health')
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get()
  getHealth() {
    return { status: 'ok', service: 'messenger-backend' };
  }

  @Get('ready')
  async getReadiness(@Res({ passthrough: true }) response: Response) {
    const result = await this.health.checkReadiness();
    response.status(result.status === 'ok' ? 200 : 503);
    return result;
  }
}
