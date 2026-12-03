import { createFileRoute, redirect } from '@tanstack/react-router';
import { TablePage, GAME_IDS } from '@/components/home/TablePage';
import type { GameCategory } from '@/components/home/HomeLayout';

export const Route = createFileRoute('/play/$game')({
  beforeLoad: ({ params }) => { if (!GAME_IDS.includes(params.game as GameCategory)) throw redirect({ to: '/' }); },
  head: () => ({ meta: [{ title: 'Choose your table — JSK Rummy' }, { name: 'description', content: 'Pick the speed, table level and number of players for Points, Pool, Deals or Practice Rummy.' }] }),
  component: Page,
});
function Page() { const { game } = Route.useParams(); return <TablePage game={game as GameCategory} />; }
