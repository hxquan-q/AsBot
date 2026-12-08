import React from 'react';
import ReactDOM from 'react-dom/client';
import { RouterProvider } from 'react-router-dom';
import { router } from './router';

// Inter for Latin letters and figures, self-hosted (SIL Open Font License 1.1).
import '@fontsource-variable/inter';
import './app/global.css';
import 'react-photo-view/dist/react-photo-view.css';

import { ThemeProvider } from '@/components/providers/theme-provider';
import I18nProvider from '@/i18n/I18nProvider';
import { Toaster } from '@/components/ui/sonner';

// The embedded chat (/embed/...) sits inside another product's page. It takes
// its appearance from the address (?theme=dark, light otherwise), never from
// the WebUI preference this browser may hold or from the device color scheme.
const embedTheme = window.location.pathname.startsWith('/embed/')
  ? new URLSearchParams(window.location.search).get('theme') === 'dark'
    ? 'dark'
    : 'light'
  : null;

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ThemeProvider
      {...(embedTheme && {
        defaultTheme: embedTheme,
        storageKey: 'langbot-embed-theme',
      })}
    >
      <I18nProvider>
        <RouterProvider router={router} />
        {/* Top centre, clear of the composer's send button and the account row. */}
        <Toaster position="top-center" />
      </I18nProvider>
    </ThemeProvider>
  </React.StrictMode>,
);
