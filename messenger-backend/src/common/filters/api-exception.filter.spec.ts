import { BadRequestException, HttpException } from '@nestjs/common';
import { ApiExceptionFilter } from './api-exception.filter';

describe('ApiExceptionFilter', () => {
  function invoke(exception: unknown, path = '/messages?secret=value') {
    const json = jest.fn();
    const status = jest.fn().mockReturnValue({ json });
    const host = {
      switchToHttp: () => ({
        getResponse: () => ({ status }),
        getRequest: () => ({ path }),
      }),
    } as never;
    new ApiExceptionFilter().catch(exception, host);
    return { status, json };
  }

  it('formats known HTTP errors and strips query strings', () => {
    const { status, json } = invoke(new BadRequestException(['bad input']));
    expect(status).toHaveBeenCalledWith(400);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 400,
        code: 'BAD_REQUEST',
        message: ['bad input'],
        path: '/messages',
      }),
    );
  });

  it('hides unknown exception details', () => {
    const { json } = invoke(new Error('secret driver details'));
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 500,
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Internal server error',
      }),
    );
  });

  it('uses HTTP_ERROR for an unmapped HttpException status', () => {
    const { json } = invoke(new HttpException('custom', 499));
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({ statusCode: 499, code: 'HTTP_ERROR' }),
    );
  });
});
