import { UserService } from '../user/user.service';
import { AuthService } from './auth.service';

describe('AuthService.validateUser', () => {
  it('rejects overlong UTF-8 passwords before querying users', async () => {
    const findOne = jest.fn();
    const service = new AuthService(
      { findOne } as unknown as UserService,
      {} as never,
    );

    await expect(
      service.validateUser('sample-user', '😀'.repeat(19)),
    ).resolves.toBeNull();
    expect(findOne).not.toHaveBeenCalled();
  });
});
