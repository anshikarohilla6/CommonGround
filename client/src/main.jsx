import React from 'react';
import { createRoot } from 'react-dom/client';
import { GoogleOAuthProvider } from '@react-oauth/google';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { GOOGLE_CLIENT_ID } from './lib/api.js';
import './styles.css';

const app = <BrowserRouter><App /></BrowserRouter>;

createRoot(document.getElementById('root')).render(
  GOOGLE_CLIENT_ID ? <GoogleOAuthProvider clientId={GOOGLE_CLIENT_ID}>{app}</GoogleOAuthProvider> : app
);
