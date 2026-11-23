import { validateSync } from 'class-validator';
import { CreateUserDto } from './create-user.dto';

describe('CreateUserDto password byte limit', () => {
  function errorsFor(password: string) {
    return validateSync(
      Object.assign(new CreateUserDto(), {
        email: 'user@example.test',
        username: 'sample-user',
        password,
      }),
    );
  }

  it('accepts a password at bcrypt’s 72-byte limit', () => {
    expect(errorsFor('a'.repeat(72))).toHaveLength(0);
    expect(errorsFor('😀'.repeat(18))).toHaveLength(0);
  });

  it('counts Unicode code points for the minimum password length', () => {
    expect(errorsFor('😀'.repeat(8))).toHaveLength(0);
    expect(errorsFor('😀'.repeat(4))).not.toHaveLength(0);
  });

  it('rejects passwords longer than 72 UTF-8 bytes', () => {
    expect(errorsFor('a'.repeat(73))).not.toHaveLength(0);
    expect(errorsFor('😀'.repeat(19))).not.toHaveLength(0);
  });
});
