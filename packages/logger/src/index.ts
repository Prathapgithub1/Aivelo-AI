import pino, { type Logger, type LoggerOptions } from 'pino';

export type LogLevel = 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';

export interface CreateLoggerOptions {
  service: string;
  level?: LogLevel;
  environment?: string;
}

const REDACT_PATHS = [
  'password',
  '*.password',
  'token',
  '*.token',
  'accessToken',
  '*.accessToken',
  'refreshToken',
  '*.refreshToken',
  'secret',
  '*.secret',
  'apiKey',
  '*.apiKey',
  'authorization',
  '*.authorization',
  'headers.authorization',
  'headers.cookie',
  'headers["set-cookie"]',
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
];

export function createLogger(options: CreateLoggerOptions): Logger {
  const environment = options.environment ?? process.env.NODE_ENV ?? 'development';
  const level: LogLevel =
    options.level ??
    (process.env.LOG_LEVEL as LogLevel | undefined) ??
    (environment === 'test' ? 'silent' : environment === 'production' ? 'info' : 'debug');

  const pinoOptions: LoggerOptions = {
    level,
    base: {
      service: options.service,
      env: environment,
    },
    redact: {
      paths: REDACT_PATHS,
      censor: '[REDACTED]',
    },
    timestamp: pino.stdTimeFunctions.isoTime,
  };

  return pino(pinoOptions);
}

export type { Logger };
