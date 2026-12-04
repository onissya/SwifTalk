import { ArgumentsHost } from '@nestjs/common';
import { WsExceptionFilter } from './ws-exception.filter';

describe('WsExceptionFilter', () => {
  it('emits a generic validation event without exception details', () => {
    const emit = jest.fn();
    const filter = new WsExceptionFilter();
    const host = {
      switchToWs: () => ({ getClient: () => ({ emit }) }),
    } as unknown as ArgumentsHost;

    filter.catch(new Error('secret SQL and payload'), host);

    expect(emit).toHaveBeenCalledWith('exception', {
      code: 'BAD_REQUEST',
      message: 'Invalid event payload',
    });
  });
});
