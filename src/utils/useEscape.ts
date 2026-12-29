import { useEffect, useRef } from 'react';

/** Executa `onEscape` ao apertar Esc (fechar janelas pelo teclado). */
export function useEscape(onEscape: () => void): void {
  const handler = useRef(onEscape);

  useEffect(() => {
    handler.current = onEscape;
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handler.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
