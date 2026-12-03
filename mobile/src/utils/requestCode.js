import { useRef } from 'react';

// A code made once when a person starts a change. If the same request is sent again (a weak
// connection, a double tap) the shop computer sees the same code and saves it only once.
export function newRequestCode() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') return globalThis.crypto.randomUUID();
  // A version 4 UUID. It only has to be different each time, not secret.
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (letter) => {
    const digit = Math.floor(Math.random() * 16);
    return (letter === 'x' ? digit : (digit & 0x3) | 0x8).toString(16);
  });
}

// Keeps one request code for a form. Call renew() when the form changes (a changed form is a
// different request) and after a successful save.
export function useRequestCode() {
  const code = useRef(null);
  if (code.current === null) code.current = newRequestCode();
  return { current: () => code.current, renew: () => { code.current = newRequestCode(); } };
}
