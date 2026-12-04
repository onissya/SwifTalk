import { ForbiddenException } from '@nestjs/common';
import { ExecutionContext } from '@nestjs/common';
import { PrismaService } from '../../prisma.service';
import { ChatParticipantGuard } from './chat-participant.guard';

describe('ChatParticipantGuard', () => {
  function context(chatId: string, userId = 42) {
    return {
      switchToHttp: () => ({
        getRequest: () => ({ params: { chatId }, user: { userId } }),
      }),
    } as unknown as ExecutionContext;
  }

  it('rejects a non-canonical numeric chat ID before querying membership', async () => {
    const findUnique = jest.fn();
    const guard = new ChatParticipantGuard({
      chatParticipants: { findUnique },
    } as unknown as PrismaService);

    await expect(guard.canActivate(context('1e2'))).rejects.toThrow(
      'Invalid chat ID',
    );
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('checks membership using the authenticated user before upload staging', async () => {
    const findUnique = jest.fn().mockResolvedValue(null);
    const guard = new ChatParticipantGuard({
      chatParticipants: { findUnique },
    } as unknown as PrismaService);

    await expect(guard.canActivate(context('3'))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(findUnique).toHaveBeenCalledWith({
      where: { userId_chatId: { userId: 42, chatId: 3 } },
      select: { userId: true },
    });
  });
});
