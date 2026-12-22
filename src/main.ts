import { mount } from 'svelte';
import App from './App.svelte';
import './app.css';
import { bridge } from './data/bridge';
import { exportAll, importAll } from './data/repo';

// Test hooks for the browser build only (never present in the desktop app).
if (!bridge.isTauri) (window as unknown as Record<string, unknown>).__atlas = { exportAll, importAll, bridge };

const app = mount(App, { target: document.getElementById('app')! });
export default app;
