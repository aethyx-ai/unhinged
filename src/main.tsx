import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';
// No StrictMode: the engine owns a persistent WebGL/Rapier context that must boot exactly once.
createRoot(document.getElementById('root')!).render(<App />);
