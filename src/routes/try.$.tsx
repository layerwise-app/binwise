import { createFileRoute } from '@tanstack/react-router';
import { App } from '~/app/App';
import { readSearch } from '~/app/search';
import { tryClient } from '~/client/try-client';
import { seo } from '~/utils/seo';

const client = tryClient();

// Everything here runs in the browser: no session, no server calls.
export const Route = createFileRoute('/try/$')({
  ssr: false,
  validateSearch: readSearch,
  head: () => seo({ title: 'Pedal & Post, try mode', noindex: true }),
  component: TryPage
});

function TryPage() {
  const { _splat = '' } = Route.useParams();
  return <App client={client} path={_splat} search={Route.useSearch()} />;
}
