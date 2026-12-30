/// <reference types="vite/client" />

import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './app/App';
import { registerServiceWorker } from './pwa/register';
import { takePcAddress } from './app/pcMode';
import { installBooksLoading } from './app/booksLoading';
import { installBackGuard } from './app/backGuard';
import './index.css';

takePcAddress();
installBooksLoading();
installBackGuard();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
);

if (import.meta.env.PROD) registerServiceWorker();
