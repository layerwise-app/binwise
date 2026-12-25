import { createFileRoute, getRouteApi } from '@tanstack/react-router';
import { useMemo } from 'react';
import { App } from '~/app/App';
import { readSearch } from '~/app/search';
import { liveClient } from '~/client/live';
import { NotFound } from '~/components/NotFound';

export const Route = createFileRoute('/dashboard/$workspaceId/$')({
  ssr: false,
  validateSearch: readSearch,
  component: WorkspacePage
});

const workspaceRoute = getRouteApi('/dashboard/$workspaceId');

function WorkspacePage() {
  const { opened, workspaces } = workspaceRoute.useLoaderData();
  const { _splat = '' } = Route.useParams();
  const search = Route.useSearch();
  const client = useMemo(() => opened && liveClient(opened.workspace, opened.user), [opened]);
  if (!client) return <NotFound title='This workspace isn’t here'>It was deleted, or you’re not a member.</NotFound>;
  return <App key={client.workspaceId} client={client} path={_splat} search={search} workspaces={workspaces} />;
}
