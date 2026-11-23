import { PrismaService } from '../prisma.service';
import { UserService } from './user.service';

describe('UserService', () => {
  it('requests only public fields when listing users', async () => {
    const users = [{ id: 1, username: 'alice', name: 'Alice' }];
    const findMany = jest.fn().mockResolvedValue(users);
    const prisma = {
      user: { findMany },
    } as unknown as PrismaService;
    const service = new UserService(prisma);

    await expect(service.findAll()).resolves.toEqual(users);
    expect(findMany).toHaveBeenCalledWith({
      select: {
        id: true,
        username: true,
        name: true,
      },
    });
  });
});
