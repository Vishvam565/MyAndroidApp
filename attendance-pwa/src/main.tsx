import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import App from '@/App';
import { applyThemeToDocument, getInitialTheme } from '@/hooks/theme';
import { initPwaServiceWorker } from '@/services';
import './index.css';

applyThemeToDocument(getInitialTheme());
initPwaServiceWorker();

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error('Root element #root was not found in index.html');
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
