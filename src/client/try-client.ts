import type { Input, MethodName, Output } from '~/core/api';
import { localTimeZone } from '~/core/day';
import { shop } from '~/sample/pedal-and-post';
import type { Client } from './client';
import { preparePhoto, readDataUrl } from './photo';

/** The database opens on the first call, so the page shows before it loads. */
export function tryClient(): Client {
  const database = () => import('./try-loader').then((loader) => loader.loadTry());
  return {
    mode: 'try', workspaceId: 'pedal-and-post', name: shop.name, currency: shop.currency, timeZone: localTimeZone(), role: 'owner',
    user: { id: 'you', name: 'You', email: '' },
    call: async <Name extends MethodName>(name: Name, input: Input<Name>) => (await database()).call(name, input) as Promise<Output<Name>>,
    async uploadPhoto(itemId, photo) {
      const small = await preparePhoto(new File([photo], 'photo', { type: photo.type }), 800);
      await (await database()).setPhoto(itemId, await readDataUrl(small));
    },
    reset: async () => (await database()).reset()
  };
}
