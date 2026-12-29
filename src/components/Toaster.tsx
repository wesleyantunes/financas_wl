import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { subscribeNotices } from '../utils/notify';
import type { Notice } from '../utils/notify';

export const Toaster: React.FC = () => {
  const [notice, setNotice] = useState<Notice | null>(null);

  useEffect(() => subscribeNotices(setNotice), []);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), notice.kind === 'error' ? 5000 : 2800);
    return () => clearTimeout(timer);
  }, [notice]);

  if (!notice) return null;
  const isError = notice.kind === 'error';

  return (
    <div key={notice.id} className={`toast ${isError ? 'toast-error' : ''}`} role={isError ? 'alert' : 'status'}>
      {isError ? <AlertCircle size={18} /> : <CheckCircle2 size={18} />}
      <span>{notice.message}</span>
    </div>
  );
};
