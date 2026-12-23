/**
 * Saves a text field when it is left, and also when it is taken away while holding an edit.
 * Browsers disagree on whether removing a focused field reports the change, and by then the
 * open item may be gone, so the field names its own item in data-id.
 */
export function autosave(node: HTMLInputElement | HTMLTextAreaElement, save: (value: string, id: string) => unknown): { destroy(): void } {
  let edited = false;
  const typed = () => (edited = true);
  const commit = () => {
    if (!edited) return;
    edited = false;
    void save(node.value, node.dataset.id ?? '');
  };
  node.addEventListener('input', typed);
  node.addEventListener('change', commit);
  return {
    destroy() {
      commit();
      node.removeEventListener('input', typed);
      node.removeEventListener('change', commit);
    },
  };
}
