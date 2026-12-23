import { beforeEach, describe, expect, it } from 'vitest';
import { autosave } from './autosave';

class Field extends EventTarget {
  value = '';
  type(v: string) {
    this.value = v;
    this.dispatchEvent(new Event('input'));
  }
  leave() {
    this.dispatchEvent(new Event('change'));
  }
}
describe('autosave', () => {
  let f: Field;
  let saved: string[];
  const save = (v: string, id: string) => saved.push(`${id}=${v}`);
  const open = (value: string, id = 'a', required = false) => autosave(f as unknown as HTMLInputElement, { id, value, save, required });
  beforeEach(() => {
    f = new Field();
    saved = [];
  });
  it('saves when left, once', () => {
    open('old');
    f.type('new');
    f.leave();
    f.leave();
    expect(saved).toEqual(['a=new']);
  });
  it('saves when it is taken away, and only if edited', () => {
    open('old').destroy();
    expect(saved).toEqual([]);
    const h = open('old');
    f.type('unsaved');
    h.destroy();
    expect(saved).toEqual(['a=unsaved']);
  });
  it('a late refresh does not undo what is being typed', () => {
    const h = open('');
    f.type('first');
    f.leave();
    f.type('second');
    h.update({ id: 'a', value: 'first', save });
    expect(f.value).toBe('second');
    f.leave();
    expect(saved).toEqual(['a=first', 'a=second']);
  });
  it('follows changes made elsewhere when idle', () => {
    const h = open('old');
    h.update({ id: 'a', value: 'undone', save });
    expect(f.value).toBe('undone');
  });
  it('an edit goes to the item it was typed for', () => {
    const h = open('A text');
    f.type('for A');
    h.update({ id: 'b', value: 'B text', save });
    expect(saved).toEqual(['a=for A']);
    expect(f.value).toBe('B text');
  });
  it('a name cannot be emptied', () => {
    open('Goa', 'a', true);
    f.type('  ');
    f.leave();
    expect(saved).toEqual([]);
    expect(f.value).toBe('Goa');
  });
});
