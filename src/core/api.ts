import { runMethod, type Context, type Method } from './context';
import { AppError } from './errors';
import { counts } from './services/counts';
import { items } from './services/items';
import { orders, suppliers } from './services/orders';
import { places } from './services/places';
import { stock } from './services/stock';
import { workspaceMethods } from './services/workspace';

/** Every operation inside a workspace. The server and try mode share it. */
export const api = { stock, items, places, orders, suppliers, counts, workspace: workspaceMethods };

type Api = typeof api;
export type MethodName = { [Group in keyof Api]: `${Group & string}.${keyof Api[Group] & string}` }[keyof Api];
type Lookup<Name extends MethodName> = Name extends `${infer Group}.${infer Key}`
  ? Group extends keyof Api ? (Key extends keyof Api[Group] ? Api[Group][Key] : never) : never
  : never;
export type Input<Name extends MethodName> = Lookup<Name> extends { sent: infer Sent } ? Sent : never;
export type Output<Name extends MethodName> = Lookup<Name> extends { run: (ctx: Context, input: any) => Promise<infer Result> } ? Result : never;

export const methods = new Map<string, Method>(
  Object.entries(api).flatMap(([group, entries]) => Object.entries(entries).map(([key, value]) => [`${group}.${key}`, value as Method] as const))
);

export function callMethod(ctx: Context, name: string, input: unknown): Promise<unknown> {
  const target = methods.get(name);
  if (!target) throw new AppError('not_found', 'Unknown action.');
  return runMethod(ctx, target, input);
}
