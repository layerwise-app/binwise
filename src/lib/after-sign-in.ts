/** Keeps an invitation's token through signing in. Only tokens, never addresses. */
export function readInvite(search: Record<string, unknown>): { invite?: string } {
  return typeof search.invite === 'string' && /^[\w-]{20,80}$/.test(search.invite) ? { invite: search.invite } : {};
}

export const afterSignIn = (invite?: string) =>
  invite ? { to: '/invite/$token' as const, params: { token: invite } } : { to: '/dashboard' as const, search: {} };

/** Better Auth's errors in this app's words. */
export function authMessage(error: { code?: string; message?: string }, fallback: string): string {
  switch (error.code) {
    case 'INVALID_OTP': return 'This code isn\u2019t right. Check it and try again.';
    case 'OTP_EXPIRED': return 'This code has expired. Ask for a new one.';
    case 'TOO_MANY_ATTEMPTS': return 'Too many tries. Ask for a new code.';
    case 'INVALID_EMAIL_OR_PASSWORD': return 'The email or password isn\u2019t right.';
    case 'USER_ALREADY_EXISTS':
    case 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL': return 'This address already has an account. Sign in instead.';
    default: return error.message ?? fallback;
  }
}
