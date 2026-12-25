import { createFileRoute, Outlet, redirect } from '@tanstack/react-router';
import { getAccount, openWorkspace } from '~/server/functions';
import { seo } from '~/utils/seo';

export const Route = createFileRoute('/dashboard/$workspaceId')({
  ssr: 'data-only',
  // The server checks the session and the membership; screens check again on every call.
  loader: async ({ params }) => {
    const [opened, account] = await Promise.all([openWorkspace({ data: { workspaceId: params.workspaceId } }), getAccount()]);
    if (!opened.ok && opened.code === 'signed_out') throw redirect({ to: '/sign-in' });
    if (!opened.ok && opened.code !== 'not_found') throw new Error(opened.message);
    return { opened: opened.ok ? opened.data : null, workspaces: account.ok ? account.data.workspaces : [] };
  },
  // Moving between screens doesn't ask again.
  staleTime: Infinity,
  head: ({ loaderData }) => seo({ title: loaderData?.opened ? `${loaderData.opened.workspace.name}, Binwise` : 'Binwise', noindex: true }),
  component: Outlet
});
