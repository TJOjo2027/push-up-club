import { render } from 'preact';
import { useEffect } from 'preact/hooks';
import '@fontsource/pixelify-sans/400.css';
import '@fontsource/pixelify-sans/700.css';
import '@fontsource/silkscreen/400.css';
import './styles.css';
import { CODE_RE } from '../shared/rules';
import { refreshProfile, usePath } from './store';
import { Home, NewRoom } from './home';
import { RoomScreen } from './room';
import { BoardScreen, ClubScreen, CrewScreen } from './club';

function App() {
  const path = usePath();
  useEffect(() => { refreshProfile(); }, []);
  const seg = path.replace(/^\/+|\/+$/g, '');
  let screen;
  if (seg === '') screen = <Home />;
  else if (seg === 'new') screen = <NewRoom />;
  else if (seg === 'climb') screen = <NewRoom climb />;
  else if (seg === 'club') screen = <ClubScreen />;
  else if (seg === 'crew') screen = <CrewScreen />;
  else if (seg === 'board') screen = <BoardScreen />;
  else if (CODE_RE.test(seg.toUpperCase())) screen = <RoomScreen key={seg.toUpperCase()} code={seg.toUpperCase()} />;
  else screen = <Home />;
  return <>{screen}<div class="crt" aria-hidden="true" /></>;
}

render(<App />, document.getElementById('app')!);
