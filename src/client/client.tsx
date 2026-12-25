import { keepPreviousData, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { toast } from 'sonner';
import type { Input, MethodName, Output } from '~/core/api';
import type { Role } from '~/core/context';
import { AppError, messageOf } from '~/core/errors';
import { newId } from '~/core/ids';
import { datesIn } from './format';

/** What the screens talk to: the server, or the database in this browser. */
export type Client = {
  mode: 'live' | 'try';
  workspaceId: string;
  name: string;
  currency: string;
  /** The workspace's calendar: every day and time on screen uses it. */
  timeZone: string;
  role: Role;
  user: { id: string; name: string; email: string };
  call: <Name extends MethodName>(name: Name, input: Input<Name>) => Promise<Output<Name>>;
  uploadPhoto: (itemId: string, photo: Blob) => Promise<void>;
  /** Puts the sample data back. Only in try mode. */
  reset?: () => Promise<void>;
};

const ClientContext = createContext<Client | null>(null);
export const ClientProvider = ClientContext.Provider;

export function useClient(): Client {
  const client = useContext(ClientContext);
  if (!client) throw new Error('This component needs a ClientProvider.');
  return client;
}

/** Writes days and times in the workspace's time zone. */
export const useDates = () => datesIn(useClient().timeZone);

export function useCan(role: Role): boolean {
  const order: Role[] = ['staff', 'manager', 'owner'];
  return order.indexOf(useClient().role) >= order.indexOf(role);
}

export function useRead<Name extends MethodName>(
  name: Name,
  input: Input<Name>,
  options: { enabled?: boolean; keep?: boolean } = {}
): UseQueryResult<Output<Name>> {
  const client = useClient();
  return useQuery({
    queryKey: [client.workspaceId, name, input],
    queryFn: () => client.call(name, input),
    enabled: options.enabled,
    placeholderData: options.keep ? keepPreviousData : undefined,
    staleTime: 5_000,
    // Offline, say so instead of waiting without a word. Try mode never needs a connection.
    networkMode: 'always',
    // Other people move stock too: refresh now and then while the page is open.
    refetchInterval: client.mode === 'live' ? 60_000 : false,
    retry: (count, error) => !(error instanceof AppError) && count < 2
  });
}

/** Runs a change, shows problems, and refreshes everything on screen. */
export function useAct() {
  const client = useClient();
  const queries = useQueryClient();
  const [isBusy, setBusy] = useState(false);
  const refresh = useCallback(() => queries.invalidateQueries({ queryKey: [client.workspaceId] }), [client.workspaceId, queries]);
  const act = useCallback(
    async <Name extends MethodName>(name: Name, input: Input<Name>, options: { quiet?: boolean } = {}): Promise<Output<Name> | null> => {
      setBusy(true);
      try {
        const result = await client.call(name, input);
        await refresh();
        return result;
      } catch (error) {
        if (options.quiet) throw error;
        toast.error(messageOf(error));
        return null;
      } finally {
        setBusy(false);
      }
    },
    [client, refresh]
  );
  return useMemo(() => ({ act, isBusy, refresh }), [act, isBusy, refresh]);
}

export const newRequestId = () => newId();
