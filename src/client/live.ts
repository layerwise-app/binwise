import type { Input, MethodName, Output } from '~/core/api';
import { AppError } from '~/core/errors';
import type { WorkspaceLink } from '~/core/accounts';
import { callApi, uploadPhoto } from '~/server/functions';
import type { Answer } from '~/server/request';
import type { Client } from './client';
import { isRepeatable } from './repeatable';

function unwrap<T>(answer: Answer<T>): T {
  if (answer.ok) return answer.data;
  if (answer.code === 'signed_out') window.location.assign('/sign-in');
  throw new AppError(answer.code, answer.message);
}

export function liveClient(workspace: WorkspaceLink, user: Client['user']): Client {
  return {
    mode: 'live', workspaceId: workspace.id, name: workspace.name, currency: workspace.currency, timeZone: workspace.timeZone, role: workspace.role, user,
    async call<Name extends MethodName>(name: Name, input: Input<Name>): Promise<Output<Name>> {
      for (let attempt = 0; ; attempt++) {
        try {
          return unwrap(await callApi({ data: { workspaceId: workspace.id, name, input } })) as Output<Name>;
        } catch (error) {
          if (error instanceof AppError) throw error;
          // The connection dropped. The same request ID makes sending it again safe.
          if (attempt >= 2 || !isRepeatable(name)) throw new AppError('offline', 'Can\u2019t reach Binwise. Check your connection and try again.');
          await new Promise((resolve) => setTimeout(resolve, 400 * 2 ** attempt));
        }
      }
    },
    async uploadPhoto(itemId, photo) {
      const data = new FormData();
      data.set('workspaceId', workspace.id);
      data.set('itemId', itemId);
      data.set('file', photo);
      let answer;
      try {
        answer = await uploadPhoto({ data });
      } catch {
        throw new AppError('offline', 'The upload didn\u2019t finish. Check your connection and try again.');
      }
      unwrap(answer as Answer<unknown>);
    }
  };
}
