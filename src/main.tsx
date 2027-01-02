import "@fontsource-variable/geist/index.css";
import "@fontsource-variable/geist-mono/index.css";
import "@fontsource-variable/bricolage-grotesque/index.css";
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
import './styles/prism/index.css';

// Numeric/categorical health only. Never send exceptions, URLs or user text.
const healthEvent=(type:'ready'|'error'|'longtask',amount=1)=>void fetch('/api/system/launch-health/event',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type,amount})}).catch(()=>{});
window.addEventListener('error',()=>healthEvent('error'));
window.addEventListener('unhandledrejection',()=>healthEvent('error'));
healthEvent('ready');
try {
  if(PerformanceObserver.supportedEntryTypes.includes('longtask')){
    healthEvent('longtask',0);
    new PerformanceObserver(list=>healthEvent('longtask',Math.min(50,list.getEntries().length))).observe({type:'longtask',buffered:true});
  }
}catch{/* no observer on this browser */}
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
