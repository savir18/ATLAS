import { mount } from 'svelte';
import App from './App.svelte';
import './fonts.css';
import './app.css';
import { bridge } from './data/bridge';
import * as repo from './data/repo';
import * as tripsRepo from './data/tripsRepo';
import * as planRepo from './data/planRepo';
import * as gamesRepo from './data/gamesRepo';
import { store } from './data/store.svelte';

// Test hooks for the browser build only (never present in the desktop app).
if (!bridge.isTauri) (window as unknown as Record<string, unknown>).__atlas = { ...repo, repo, tripsRepo, planRepo, gamesRepo, store, bridge };

const app = mount(App, { target: document.getElementById('app')! });
export default app;
