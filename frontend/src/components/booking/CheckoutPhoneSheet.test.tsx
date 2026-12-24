// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const updateMe = vi.fn();
vi.mock('@/lib/api/auth', () => ({ updateMe: (...a: unknown[]) => updateMe(...a) }));
vi.mock('@/store/authStore', () => ({ useAuthStore: (f: (s: unknown) => unknown) => f({ setUser: vi.fn() }) }));
vi.mock('@/components/ui', () => ({ BottomSheet: ({ isOpen, children }: { isOpen: boolean; children: React.ReactNode }) => (isOpen ? <div>{children}</div> : null) }));
import { CheckoutPhoneSheet } from './CheckoutPhoneSheet';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let box: HTMLDivElement;
beforeEach(() => { box = document.createElement('div'); document.body.appendChild(box); root = createRoot(box); updateMe.mockReset(); });
afterEach(() => { act(() => root.unmount()); box.remove(); });

async function submit(value: string, onSaved: () => void) {
  await act(async () => root.render(<CheckoutPhoneSheet isOpen onClose={vi.fn()} onSaved={onSaved} action="Save and pay" />));
  const input = box.querySelector('input')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => { box.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
}

describe('CheckoutPhoneSheet', () => {
  it('saves the number and carries on, dropping a pasted country code', async () => {
    updateMe.mockResolvedValue({ user: {} });
    const onSaved = vi.fn();
    await submit('+91 98765 43210', onSaved);
    expect(updateMe).toHaveBeenCalledWith({ phoneNumber: '+91 9876543210' });
    expect(onSaved).toHaveBeenCalledOnce();
  });
  it('does not carry on with a bad number or a failed save', async () => {
    const onSaved = vi.fn();
    await submit('12345', onSaved);
    expect(updateMe).not.toHaveBeenCalled();
    updateMe.mockRejectedValue({ message: 'That number is taken' });
    await submit('9876543210', onSaved);
    expect(box.querySelector('[role="alert"]')!.textContent).toContain('taken');
    expect(onSaved).not.toHaveBeenCalled();
  });
});
