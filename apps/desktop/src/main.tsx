import { useEffect, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import Ear from './screens/Ear';
import './styles/base.css';
import './styles/app.css';

/** Once the window has drawn, the boot script (public/boot.js) stays quiet: it only speaks when the window cannot start. */
function Started({ children }: { children: ReactNode }) {
  useEffect(() => { (window as unknown as { __nullStarted: boolean }).__nullStarted = true; }, []);
  return children;
}
createRoot(document.getElementById('root')!).render(<Started>{location.hash === '#/ear' ? <Ear /> : <App />}</Started>);
