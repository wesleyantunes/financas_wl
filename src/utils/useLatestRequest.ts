import { useCallback, useRef } from 'react';

/**
 * Evita que a resposta de uma consulta antiga sobrescreva a mais nova
 * (ex.: trocar de mês rápido). Chame ao iniciar; a função devolvida diz se ainda é a atual.
 */
export function useLatestRequest(): () => () => boolean {
  const latest = useRef(0);
  return useCallback(() => {
    const id = ++latest.current;
    return () => id === latest.current;
  }, []);
}
