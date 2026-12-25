export type ErrorCode =
  | 'signed_out'
  | 'forbidden'
  | 'not_found'
  | 'invalid'
  | 'short'
  | 'conflict'
  | 'limit'
  | 'try_mode'
  | 'offline'
  | 'failed';

/** An error whose message is written for the person using the app. */
export class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export function messageOf(error: unknown): string {
  return error instanceof AppError
    ? error.message
    : 'Something went wrong. Try again.';
}
