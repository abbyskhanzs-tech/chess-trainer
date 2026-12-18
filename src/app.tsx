import { useEffect, useState } from 'preact/hooks';
import { Home } from './screens/Home';
import { ImportScreen } from './screens/Import';
import { Games } from './screens/Games';
import { ReviewScreen } from './screens/Review';
import { Deck } from './screens/Deck';
import { Tactics } from './screens/Tactics';
import { BlunderCheck } from './screens/BlunderCheck';
import { Placement } from './screens/Placement';
import { SettingsScreen } from './screens/Settings';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { getEngine } from './lib/engine';

function useHash(): string[] {
  const read = () => (location.hash.replace(/^#\/?/, '') || 'home').split('/');
  const [route, setRoute] = useState(read());
  useEffect(() => {
    const on = () => {
      getEngine().clearQueue();
      setRoute(read());
      window.scrollTo(0, 0);
    };
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return route;
}

const NAV = [
  ['home', 'Today'],
  ['deck', 'Deck'],
  ['tactics', 'Tactics'],
  ['games', 'Games'],
  ['settings', 'More']
] as const;

export function App() {
  const [page, arg] = useHash();
  let screen;
  switch (page) {
    case 'import': screen = <ImportScreen />; break;
    case 'games': screen = <Games />; break;
    case 'review': screen = <ReviewScreen id={decodeURIComponent(arg ?? '')} />; break;
    case 'deck': screen = <Deck />; break;
    case 'tactics': screen = <Tactics />; break;
    case 'blunder': screen = <BlunderCheck />; break;
    case 'placement': screen = <Placement />; break;
    case 'settings': screen = <SettingsScreen />; break;
    default: screen = <Home />;
  }
  return (
    <div class="app">
      <main class="screen">
        <ErrorBoundary key={page}>{screen}</ErrorBoundary>
      </main>
      <nav class="tabbar">
        {NAV.map(([id, label]) => (
          <a href={`#/${id}`} class={page === id || (id === 'games' && (page === 'review' || page === 'import')) ? 'active' : ''}>
            <span class={`ico ico-${id}`} aria-hidden="true" />
            {label}
          </a>
        ))}
      </nav>
    </div>
  );
}
