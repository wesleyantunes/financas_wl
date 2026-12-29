export interface Notice {
  id: number;
  kind: 'success' | 'error';
  message: string;
}

type Listener = (notice: Notice) => void;

let listener: Listener | null = null;
let nextId = 0;

const emit = (kind: Notice['kind'], message: string) => {
  nextId += 1;
  listener?.({ id: nextId, kind, message });
};

/** Avisos do app. Exibidos por <Toaster />, montado uma única vez em App. */
export const notify = {
  success: (message: string) => emit('success', message),
  error: (message: string) => emit('error', message)
};

export const subscribeNotices = (next: Listener) => {
  listener = next;
  return () => {
    if (listener === next) listener = null;
  };
};
