import { env, waitUntil } from 'cloudflare:workers';
import { getRequestHeader, getRequestHeaders, getRequestUrl } from '@tanstack/react-start/server';
import { findMembership } from '~/core/accounts';
import type { Context } from '~/core/context';
import { AppError, type ErrorCode } from '~/core/errors';
import { auth } from '~/lib/auth';
import { d1 } from './d1';

export type Answer<T> = { ok: true; data: T } | { ok: false; code: ErrorCode; message: string };

/** Turns expected errors into data, and logs the rest without showing details. */
export async function answer<T>(work: () => Promise<T>): Promise<Answer<T>> {
  try {
    // The session cookie is sent to embedded pages too, so refuse other sites.
    if (getRequestHeader('sec-fetch-site') === 'cross-site') throw new AppError('forbidden', 'This request came from another site.');
    return { ok: true, data: await work() };
  } catch (error) {
    if (error instanceof AppError) return { ok: false, code: error.code, message: error.message };
    console.error('[binwise]', error);
    return { ok: false, code: 'failed', message: 'Something went wrong. Try again.' };
  }
}

export async function requireUser(): Promise<{ id: string; name: string; email: string }> {
  const session = await auth.api.getSession({ headers: getRequestHeaders() });
  if (!session) throw new AppError('signed_out', 'Your session ended. Sign in again.');
  const { id, name, email } = session.user;
  return { id, name: name || email, email };
}

/** Looks up the session and the person's role in this workspace, every time. */
export async function workspaceContext(workspaceId: string): Promise<Context> {
  const user = await requireUser();
  const { role, timeZone } = await findMembership(d1, user.id, workspaceId);
  return {
    db: d1, workspaceId, user, role, isTryMode: false,
    now: () => Date.now(), timeZone,
    origin: getRequestUrl().origin,
    async sendMail(mail) {
      const { error } = await env.EMAIL.send(mail);
      if (!error) return { sent: true };
      console.warn(`[email] ${error.code} ${error.message}`);
      return { sent: false, message: mailProblem(error.code) };
    },
    defer: (work) => waitUntil(work.catch((error) => console.error('[deferred]', error))),
    files: {
      async url(key) {
        if (key.startsWith('sample:')) return `/photos/items/${key.slice(7)}`;
        try {
          return await env.STORAGE.signedUrl(key, { expiresIn: 3600 });
        } catch (error) {
          console.warn('[storage]', error);
          return null;
        }
      },
      async remove(keys) {
        const stored = keys.filter((key) => !key.startsWith('sample:'));
        if (stored.length > 0) await env.STORAGE.delete(stored);
      },
      async removeAll(prefix) {
        for (;;) {
          const { objects } = await env.STORAGE.list({ prefix, limit: 1000 });
          if (objects.length === 0) return;
          await env.STORAGE.delete(objects.map((object) => object.key));
        }
      }
    }
  };
}

function mailProblem(code: string): string {
  switch (code) {
    case 'not_published': return 'Email starts working once this app is published.';
    case 'unsubscribed':
    case 'suppressed': return 'This address can\u2019t receive email from the app. Try another one.';
    case 'recipient_limit_reached':
    case 'daily_limit_reached':
    case 'team_daily_limit_reached': return 'Today\u2019s email limit is reached. Try again tomorrow.';
    default: return 'The email couldn\u2019t be sent. Try again later.';
  }
}
