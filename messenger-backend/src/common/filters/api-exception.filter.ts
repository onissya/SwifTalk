import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { Request, Response } from 'express';

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const response = http.getResponse<Response>();
    const request = http.getRequest<Request>();

    const isHttp = exception instanceof HttpException;
    const statusCode = isHttp
      ? exception.getStatus()
      : HttpStatus.INTERNAL_SERVER_ERROR;
    const code = HttpStatus[statusCode] ?? 'HTTP_ERROR';
    const raw = isHttp ? exception.getResponse() : undefined;
    const message =
      typeof raw === 'string'
        ? raw
        : raw &&
            typeof raw === 'object' &&
            'message' in raw &&
            (typeof raw.message === 'string' ||
              (Array.isArray(raw.message) &&
                raw.message.every((item) => typeof item === 'string')))
          ? raw.message
          : isHttp
            ? String(HttpStatus[statusCode] ?? 'HTTP error')
            : 'Internal server error';

    response.status(statusCode).json({
      statusCode,
      code,
      message,
      path: request.path.split('?')[0],
      timestamp: new Date().toISOString(),
    });
  }
}
