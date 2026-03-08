import {
  Injectable,
  OnModuleInit,
  OnModuleDestroy,
  Logger,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { parse } from 'pg-connection-string';
import * as dotenv from 'dotenv';

// Инициализируем переменные окружения
dotenv.config();

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(PrismaService.name);
  private pool: Pool;

  constructor() {
    const connectionString = process.env.DATABASE_URL;

    if (!connectionString) {
      throw new Error('DATABASE_URL is not defined in .env');
    }

    const config = parse(connectionString);

    const pool = new Pool({
      user: config.user,
      password: config.password as string,
      host: config.host as string,
      port: Number(config.port),
      database: config.database as string,
    });

    const adapter = new PrismaPg(pool);
    super({ adapter });

    this.pool = pool;
  }

  async onModuleInit() {
    try {
      await this.$connect();
      this.logger.log('Подключение к PostgreSQL успешно!');
    } catch (error) {
      if (error instanceof Error) {
        this.logger.error('Ошибка подключения:', error.message);
      } else {
        this.logger.error('Ошибка подключения:', String(error));
      }
    }
  }

  async onModuleDestroy() {
    await this.$disconnect();
    await this.pool.end();
  }
}
