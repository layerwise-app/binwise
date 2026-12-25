import { createAuthClient } from 'better-auth/react';
import { adminClient, emailOTPClient } from 'better-auth/client/plugins';
import { localTimeZone, timeZoneHeader } from '~/core/day';

export const authClient = createAuthClient({
  plugins: [emailOTPClient(), adminClient()],
  fetchOptions: { headers: { [timeZoneHeader]: localTimeZone() } }
});

export const { useSession, signOut } = authClient;
