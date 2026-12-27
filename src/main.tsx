import "@fontsource-variable/inter/index.css";
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { MotionConfig } from 'framer-motion';
import App from './App';
import { OpeningLogo } from './components/U1Logo';
import { Dictation } from './components/Dictation';
import { Widget } from './components/Widget';
import { restoreTheme } from './lib/theme';
import './index.css';
import './studio.css';
import './code.css';
import './live.css';
import './shell.css';

restoreTheme();
const page = new URLSearchParams(location.search);
// In the Mac app, the window's own buttons sit on the page.
if (/Electron\//.test(navigator.userAgent) && /Mac/.test(navigator.userAgent)) document.documentElement.classList.add('mac-app');

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      {page.has('dictate') ? <Dictation /> : page.has('widget') ? <Widget /> : (
        <>
          <App />
          <OpeningLogo />
        </>
      )}
    </MotionConfig>
  </StrictMode>,
);
