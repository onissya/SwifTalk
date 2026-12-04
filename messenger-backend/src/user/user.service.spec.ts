import { PrismaService } from '../prisma.service';
import { UserService } from './user.service';

describe('UserService', () => {
  it('searches public users with a limit and excludes the current user', async () => {
    const users = [{ id: 1, username: 'alice', name: 'Alice' }];
    const findMany = jest.fn().mockResolvedValue(users);
    const prisma = {
      user: { findMany },
    } as unknown as PrismaService;
    const service = new UserService(prisma);

    await expect(service.search({ q: 'ali' }, 2)).resolves.toEqual(users);
    expect(findMany).toHaveBeenCalledWith({
      where: { username: { startsWith: 'ali' }, id: { not: 2 } },
      take: 20,
      orderBy: { username: 'asc' },
      select: {
        id: true,
        username: true,
        name: true,
      },
    });
  });
});
