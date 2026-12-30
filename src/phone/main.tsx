import '@fontsource-variable/inter/index.css';
import { createRoot } from 'react-dom/client';
import { MotionConfig } from 'framer-motion';
import { restoreTheme, useReducedMotionPreference } from '../lib/theme';
import { Phone } from './Phone';
import './phone.css';

restoreTheme('system');
function PhoneShell() {
  const reduced = useReducedMotionPreference();
  return <MotionConfig reducedMotion={reduced ? 'always' : 'user'} transition={reduced ? { duration: 0 } : undefined}><Phone /></MotionConfig>;
}
createRoot(document.getElementById('root')!).render(<PhoneShell />);

if (typeof window !== 'undefined' && window.isSecureContext && location.protocol === 'https:' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/phone-sw.js').catch(() => {});
  });
}
