import "@fontsource-variable/inter/index.css";
import "@fontsource-variable/space-grotesk/index.css";
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { MotionConfig } from 'framer-motion';
import App from './App';
import { Dictation } from './components/Dictation';
import { Widget } from './components/Widget';
import { restoreTheme, useReducedMotionPreference } from './lib/theme';
import './index.css';
import './studio.css';
import './code.css';
import './live.css';
import './styles/panels.css';
import './styles/workspace.css';
import './styles/activities.css';
import './styles/flagship.css';
import './shell.css';
import './styles/next.css';
import './styles/next-voice.css';
import './styles/next-panels.css';
import './styles/next-mission.css';
import './styles/next-setup.css';
import './styles/next-light.css';

restoreTheme();
const page = new URLSearchParams(location.search);
// In the Mac app, the window's own buttons sit on the page.
if (/Electron\//.test(navigator.userAgent) && /Mac/.test(navigator.userAgent)) document.documentElement.classList.add('mac-app');

function Shell() {
  const reduced = useReducedMotionPreference();
  return (
    <MotionConfig reducedMotion={reduced ? 'always' : 'user'} transition={reduced ? { duration: 0 } : undefined}>
      {page.has('dictate') ? <Dictation /> : page.has('widget') ? <Widget /> : (
        <App />
      )}
    </MotionConfig>
  );
}
createRoot(document.getElementById('root')!).render(<StrictMode><Shell /></StrictMode>);
