import { INestApplication } from '@nestjs/common';
import {
  allowConfiguredOrigin,
  allowValidatedFrontendOrigin,
  configureApp,
} from './configure-app';

function isAllowed(origin: string | undefined): Promise<boolean | undefined> {
  return new Promise((resolve, reject) => {
    allowConfiguredOrigin('http://localhost:3000')(origin, (error, allow) => {
      if (error) reject(error);
      else resolve(allow);
    });
  });
}

describe('allowConfiguredOrigin', () => {
  it('allows the configured origin and requests without Origin, rejecting others', async () => {
    await expect(isAllowed('http://localhost:3000')).resolves.toBe(true);
    await expect(isAllowed('http://evil.example')).resolves.toBe(false);
    await expect(isAllowed(undefined)).resolves.toBe(true);
  });
});

it('uses the same validated origin for Socket.IO CORS', () => {
  const app = {
    use: jest.fn(),
    useGlobalPipes: jest.fn(),
    useGlobalFilters: jest.fn(),
    enableCors: jest.fn(),
  } as unknown as INestApplication;
  configureApp(app, 'http://localhost:3000');
  const callback = jest.fn();

  allowValidatedFrontendOrigin('http://localhost:3000', callback);
  expect(callback).toHaveBeenCalledWith(null, true);
  allowValidatedFrontendOrigin('http://localhost:3000/', callback);
  expect(callback).toHaveBeenLastCalledWith(null, false);
});
