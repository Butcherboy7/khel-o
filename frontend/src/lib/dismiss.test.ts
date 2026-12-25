import { beforeEach, describe, expect, it, vi } from 'vitest';

const tick = (ms = 120) => new Promise((r) => setTimeout(r, ms));
const back = async () => { window.history.back(); await tick(); };

describe('back closes the top sheet', () => {
  let openLayer: typeof import('./dismiss').openLayer;
  beforeEach(async () => {
    vi.resetModules();
    window.history.pushState({ __NA: true, page: 'list' }, '', '/list');
    window.history.pushState({ __NA: true, page: 'cafe' }, '', '/cafe');
    ({ openLayer } = await import('./dismiss'));
  });

  it('closes the sheet and stays on the page', async () => {
    let done = () => {};
    const close = vi.fn(() => done());
    done = openLayer(close);
    await back();
    expect(close).toHaveBeenCalledTimes(1);
    expect(window.location.pathname).toBe('/cafe');
    await back();
    expect(window.location.pathname).toBe('/list');
  });

  it('back still works at once after the sheet was closed with its X', async () => {
    openLayer(() => {})();
    await back();
    expect(window.location.pathname).toBe('/list');
  });

  it('closes two stacked sheets one at a time', async () => {
    const order: string[] = [];
    let a = () => {}, b = () => {};
    a = openLayer(() => { order.push('under'); a(); });
    b = openLayer(() => { order.push('top'); b(); });
    await back();
    expect(order).toEqual(['top']);
    await back();
    expect(order).toEqual(['top', 'under']);
    expect(window.location.pathname).toBe('/cafe');
  });

  it('opening and closing many times leaves one spare entry, not many', async () => {
    const before = window.history.length;
    for (let i = 0; i < 5; i += 1) openLayer(() => {})();
    expect(window.history.length).toBe(before + 1);
  });

  it('keeps what the router wrote in history', () => {
    openLayer(() => {});
    expect(window.history.state).toMatchObject({ __NA: true, page: 'cafe' });
  });
});
