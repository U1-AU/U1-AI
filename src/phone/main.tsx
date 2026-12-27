import '@fontsource-variable/inter/index.css';
import { createRoot } from 'react-dom/client';
import { MotionConfig } from 'framer-motion';
import { applyTheme } from '../lib/theme';
import { Phone } from './Phone';
import './phone.css';

applyTheme('system');
createRoot(document.getElementById('root')!).render(
  <MotionConfig reducedMotion="user">
    <Phone />
  </MotionConfig>,
);
