import { beforeEach, describe, expect, it } from 'vitest';
import { backCloses, type Trail } from './back';

/** A stand-in for the browser's history: entries, and what pressing Back does. */
class Fake implements Trail {
  entries: unknown[] = [null];
  left = false;
  onPop = () => {};
  get state() { return this.entries[this.entries.length - 1]; }
  push(s: unknown) { this.entries.push(s); }
  back() {
    if (this.entries.length === 1) { this.left = true; return; }
    this.entries.pop();
    this.onPop();
  }
}

let trail: Fake;
let open: string[];
let sync: () => void;
const show = (what: string) => { open.push(what); sync(); };
const start = () => { sync = backCloses(trail, () => open.length > 0, () => open.pop(), (f) => (trail.onPop = f)); sync(); };

beforeEach(() => { trail = new Fake(); open = []; start(); });

describe('the Back button', () => {
  it('closes what is open, one thing at a time, then leaves', () => {
    show('screen'); show('card');
    trail.back();
    expect(open).toEqual(['screen']);
    trail.back();
    expect(open).toEqual([]);
    expect(trail.left).toBe(false);
    trail.back();
    expect(trail.left).toBe(true);
  });
  it('leaves at once when everything was closed by hand', () => {
    show('card'); open.pop(); sync();
    trail.back();
    expect(trail.left).toBe(true);
  });
  it('adds one step to the history, however much is opened', () => {
    for (let i = 0; i < 5; i++) { show('card'); open.pop(); sync(); }
    expect(trail.entries).toHaveLength(2);
  });
  it('still knows its step after a reload', () => {
    show('card'); open = []; start();
    show('card');
    expect(trail.entries).toHaveLength(2);
    trail.back();
    expect(open).toEqual([]);
  });
});
