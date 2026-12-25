import { createServerFn } from '@tanstack/react-start';
import { env } from 'cloudflare:workers';
import { z } from 'zod';
import { limits, photoTypes } from '~/config';
import { acceptInvitation, createWorkspace, findMembership, listWorkspaces, viewInvitation } from '~/core/accounts';
import { callMethod } from '~/core/api';
import { allows } from '~/core/context';
import { first } from '~/core/db';
import { AppError } from '~/core/errors';
import { newId } from '~/core/ids';
import { setPhoto } from '~/core/services/items';
import { filePrefix } from '~/core/services/workspace';
import { getStorageErrorCode } from '~/lib/storage';
import { d1 } from './d1';
import { answer, requireUser, workspaceContext } from './request';

/** Runs one method of `src/core/api.ts` for a member of the workspace. */
export const callApi = createServerFn({ method: 'POST' })
  .validator(z.object({ workspaceId: z.string().max(40), name: z.string().max(60), input: z.any() }))
  .handler(({ data }) => answer(async () => (await callMethod(await workspaceContext(data.workspaceId), data.name, data.input)) as any));

export const getAccount = createServerFn({ method: 'GET' }).handler(() => answer(async () => {
  const user = await requireUser();
  return { user, workspaces: await listWorkspaces(d1, user.id) };
}));

export const openWorkspace = createServerFn({ method: 'GET' })
  .validator(z.object({ workspaceId: z.string().max(40) }))
  .handler(({ data }) => answer(async () => {
    const user = await requireUser();
    return { user, workspace: await findMembership(d1, user.id, data.workspaceId) };
  }));

export const addWorkspace = createServerFn({ method: 'POST' })
  .validator(z.object({ name: z.string().max(200), timeZone: z.string().max(60) }))
  .handler(({ data }) => answer(async () => ({ id: await createWorkspace(d1, await requireUser(), data.name, Date.now(), data.timeZone) })));

export const getInvitation = createServerFn({ method: 'GET' })
  .validator(z.object({ token: z.string().max(100) }))
  .handler(({ data }) => answer(() => viewInvitation(d1, data.token, Date.now())));

export const joinWorkspace = createServerFn({ method: 'POST' })
  .validator(z.object({ token: z.string().max(100) }))
  .handler(({ data }) => answer(async () => acceptInvitation(d1, await requireUser(), data.token, Date.now())));

/** The file's first bytes decide its type, not the name the browser sent. */
function imageType(bytes: Uint8Array): (typeof photoTypes)[number] | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes[0] === 0x89 && ascii(1, 4) === 'PNG') return 'image/png';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export const uploadPhoto = createServerFn({ method: 'POST' })
  .validator((data: unknown) => {
    if (!(data instanceof FormData)) throw new Error('Expected a form.');
    const file = data.get('file');
    return { workspaceId: String(data.get('workspaceId') ?? ''), itemId: String(data.get('itemId') ?? ''), file: file instanceof File ? file : null };
  })
  .handler(({ data }) => answer(async () => {
    const ctx = await workspaceContext(data.workspaceId);
    if (!allows(ctx.role, 'manager')) throw new AppError('forbidden', 'Only a manager or an owner can change photos.');
    if (!data.file) throw new AppError('invalid', 'Choose a photo.');
    if (data.file.size > limits.photoBytes) throw new AppError('limit', 'This photo is over 10 MB.');
    if (!(await first(d1, 'SELECT id FROM item WHERE id = ? AND workspace_id = ?', [data.itemId, ctx.workspaceId]))) throw new AppError('not_found', 'This item isn\u2019t in this workspace.');
    const body = await data.file.arrayBuffer();
    const type = imageType(new Uint8Array(body, 0, Math.min(16, body.byteLength)));
    if (!type) throw new AppError('invalid', 'Use a JPEG, PNG or WebP photo.');
    const key = `${filePrefix(ctx.workspaceId)}items/${data.itemId}/${newId()}.${type.slice(6)}`;
    try {
      await env.STORAGE.put(key, body, { contentType: type });
    } catch (error) {
      const code = getStorageErrorCode(error);
      if (code === 'StorageQuotaExceeded') throw new AppError('limit', 'Photo storage is full. Remove some photos and try again.');
      if (code === 'FileTooLarge') throw new AppError('limit', 'This photo is over 10 MB.');
      if (code === 'BlockedContent') throw new AppError('invalid', 'This photo was rejected. Use another one.');
      throw error;
    }
    await setPhoto(ctx, data.itemId, key);
    return { url: await ctx.files.url(key) };
  }));
