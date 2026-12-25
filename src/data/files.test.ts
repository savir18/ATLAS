import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('./bridge', () => ({ bridge: { isTauri: false } }));
import { saveText } from './files';

const clicked: string[] = [];
let share: ReturnType<typeof vi.fn>;
const device = (userAgent: string, canShare = true) => vi.stubGlobal('navigator', { userAgent, platform: '', maxTouchPoints: 5, canShare: () => canShare, share });

beforeEach(() => {
  clicked.length = 0;
  share = vi.fn(async () => {});
  vi.stubGlobal('document', { createElement: () => ({ click(this: { download: string }) { clicked.push(this.download); } }) });
});
afterEach(() => vi.unstubAllGlobals());

describe('saving a file on the web', () => {
  it('opens the share sheet on an iPhone', async () => {
    device('iPhone');
    expect(await saveText('a.json', '{}', 'application/json')).toBe('a.json');
    expect((share.mock.calls[0][0] as { files: File[] }).files[0].name).toBe('a.json');
    expect(clicked).toEqual([]);
  });
  it('says nothing was saved when the sheet is closed', async () => {
    device('iPhone');
    share.mockRejectedValue(new DOMException('', 'AbortError'));
    expect(await saveText('a.json', '{}', 'application/json')).toBeNull();
    expect(clicked).toEqual([]);
  });
  it('downloads when sharing is refused or not possible, and everywhere else', async () => {
    device('iPhone');
    share.mockRejectedValue(new DOMException('', 'NotAllowedError'));
    expect(await saveText('a.json', '{}', 'application/json')).toBe('a.json');
    device('iPhone', false);
    await saveText('b.json', '{}', 'application/json');
    device('Android');
    await saveText('c.json', '{}', 'application/json');
    expect(clicked).toEqual(['a.json', 'b.json', 'c.json']);
  });
});
