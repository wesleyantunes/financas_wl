import React from 'react';
import { Loader2 } from 'lucide-react';

interface LoadingStateProps {
  message?: string;
  compact?: boolean;
}

export const LoadingState: React.FC<LoadingStateProps> = ({
  message = 'Carregando dados...',
  compact = false
}) => (
  <div
    role="status"
    className="empty-state"
    style={compact ? { flexDirection: 'row', justifyContent: 'center', padding: '8px 14px' } : { padding: '72px 20px' }}
  >
    <Loader2 size={compact ? 16 : 24} className="animate-spin" />
    <span>{message}</span>
  </div>
);
