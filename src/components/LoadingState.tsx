import React from 'react';
import { Loader2 } from 'lucide-react';

interface LoadingStateProps {
  message?: string;
  compact?: boolean;
}

export const LoadingState: React.FC<LoadingStateProps> = ({
  message = 'Carregando dados...',
  compact = false
}) => {
  if (compact) {
    return (
      <div
        role="status"
        aria-live="polite"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '8px',
          padding: '8px 14px',
          borderRadius: '999px',
          background: 'var(--color-primary-soft)',
          color: 'var(--color-primary)',
          fontSize: '0.84rem',
          fontWeight: 600,
          alignSelf: 'center'
        }}
      >
        <Loader2 size={15} className="animate-spin" />
        <span>{message}</span>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="glass-card"
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '12px',
        padding: '44px 20px',
        textAlign: 'center'
      }}
    >
      <div style={{
        width: '44px',
        height: '44px',
        borderRadius: '14px',
        background: 'var(--color-primary-soft)',
        color: 'var(--color-primary)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center'
      }}>
        <Loader2 size={22} className="animate-spin" />
      </div>
      <span style={{ fontSize: '0.92rem', fontWeight: 600, color: 'var(--text-main)' }}>
        {message}
      </span>
    </div>
  );
};
