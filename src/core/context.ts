import type { z } from 'zod';
import { dayOf } from './day';
import type { Db } from './db';
import { AppError } from './errors';

export const roles = ['staff', 'manager', 'owner'] as const;
export type Role = (typeof roles)[number];

export type Mail = { to: string; subject: string; html: string; text: string };

/** Everything a request may touch. Only the server and try mode build one. */
export type Context = {
  db: Db;
  workspaceId: string;
  user: { id: string; name: string; email: string };
  role: Role;
  now: () => number;
  /** The workspace's own, never the server's or the reader's. */
  timeZone: string;
  /** Absolute URL of the site, for links in emails. */
  origin: string;
  sendMail: (mail: Mail) => Promise<{ sent: boolean; message?: string }>;
  /** Work that may finish after the answer is sent. */
  defer: (work: Promise<unknown>) => void;
  files: {
    /** A short-lived link to a private file. */
    url: (key: string) => Promise<string | null>;
    remove: (keys: string[]) => Promise<void>;
    removeAll: (prefix: string) => Promise<void>;
  };
  isTryMode: boolean;
};

/** The calendar day it is now in the workspace. */
export const todayIn = (ctx: Pick<Context, 'now' | 'timeZone'>) => dayOf(ctx.now(), ctx.timeZone);

export type Method<Input = any, Output = any> = {
  role: Role;
  input: z.ZodType<Input>;
  /** Safe to send again when the connection dropped. */
  repeatable: boolean;
  /** Needs an account, such as inviting people. */
  accountOnly: boolean;
  run: (ctx: Context, input: Input) => Promise<Output>;
};

export function method<Schema extends z.ZodType, Output>(
  role: Role,
  input: Schema,
  run: (ctx: Context, input: z.output<Schema>) => Promise<Output>,
  options: { repeatable?: boolean; accountOnly?: boolean } = {}
): Method<z.output<Schema>, Output> & { sent: z.input<Schema> } {
  return {
    role, input, run,
    repeatable: options.repeatable ?? false,
    accountOnly: options.accountOnly ?? false
  } as unknown as Method<z.output<Schema>, Output> & { sent: z.input<Schema> };
}

export function allows(role: Role, needed: Role): boolean {
  return roles.indexOf(role) >= roles.indexOf(needed);
}

/** The one way to run a method: checks the role and the input first. */
export async function runMethod(ctx: Context, target: Method, input: unknown): Promise<unknown> {
  if (!allows(ctx.role, target.role)) {
    throw new AppError('forbidden', target.role === 'owner'
      ? 'Only an owner can do this.'
      : 'Only a manager or an owner can do this.');
  }
  if (target.accountOnly && ctx.isTryMode) {
    throw new AppError('try_mode', 'This needs an account. Try mode keeps everything in your browser.');
  }
  const parsed = target.input.safeParse(input ?? {});
  if (!parsed.success) {
    throw new AppError('invalid', parsed.error.issues[0]?.message ?? 'Check the form and try again.');
  }
  return target.run(ctx, parsed.data);
}
