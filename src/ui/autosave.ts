/**
 * A text field that looks after its own edits:
 * - it saves when it is left, and also when it is taken away while holding an edit (browsers disagree
 *   on whether removing a focused field reports the change);
 * - a refresh that arrives late never overwrites what is being typed;
 * - an edit always goes to the item it was typed for, even if another one has been opened since.
 */
export interface Autosave {
  id: string;
  value: string;
  /** An emptied field goes back to its saved text instead of being saved empty. */
  required?: boolean;
  save: (value: string, id: string) => unknown;
}

export function autosave(node: HTMLInputElement | HTMLTextAreaElement, start: Autosave): { update(next: Autosave): void; destroy(): void } {
  let now = start;
  let edited = false;
  node.value = start.value;
  const typed = () => (edited = true);
  const commit = () => {
    if (!edited) return;
    edited = false;
    if (now.required && !node.value.trim()) {
      node.value = now.value;
      return;
    }
    void now.save(node.value, now.id);
  };
  node.addEventListener('input', typed);
  node.addEventListener('change', commit);
  return {
    update(next) {
      const other = next.id !== now.id;
      if (other) commit();
      const changed = next.value !== now.value;
      now = next;
      if (other || (changed && !edited)) node.value = next.value;
    },
    destroy() {
      commit();
      node.removeEventListener('input', typed);
      node.removeEventListener('change', commit);
    },
  };
}
