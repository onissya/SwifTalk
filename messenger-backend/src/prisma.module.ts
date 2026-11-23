import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service';

@Global() // Это делает PrismaService доступным везде без импорта PrismaModule в каждый файл
@Module({
  providers: [PrismaService],
  exports: [PrismaService], // Обязательно экспортируем!
})
export class PrismaModule {}
