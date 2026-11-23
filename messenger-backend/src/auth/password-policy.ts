export const MAX_BCRYPT_PASSWORD_BYTES = 72;
export const MIN_PASSWORD_CHARACTERS = 8;

// bcrypt ignores bytes after this limit, so longer passwords would collide.
export function isPasswordWithinBcryptLimit(password: string): boolean {
  return Buffer.byteLength(password, 'utf8') <= MAX_BCRYPT_PASSWORD_BYTES;
}

export function isRegistrationPasswordValid(password: string): boolean {
  return (
    Array.from(password).length >= MIN_PASSWORD_CHARACTERS &&
    isPasswordWithinBcryptLimit(password)
  );
}
