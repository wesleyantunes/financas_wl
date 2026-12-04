import React from 'react';
import { Check } from 'lucide-react';

interface TagMultiSelectProps {
  options: string[];
  selected: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
}

export const TagMultiSelect: React.FC<TagMultiSelectProps> = ({
  options,
  selected,
  onChange,
  disabled = false
}) => {
  const allOptions = Array.from(new Set([...options, ...selected]));

  const handleToggle = (tag: string) => {
    if (disabled) return;
    if (selected.includes(tag)) {
      if (selected.length <= 1) return; // Mantém ao menos 1 categoria selecionada
      onChange(selected.filter((t) => t !== tag));
    } else {
      onChange([...selected, tag]);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
        {allOptions.map((tag) => {
          const isSelected = selected.includes(tag);
          return (
            <button
              key={tag}
              type="button"
              onClick={() => handleToggle(tag)}
              disabled={disabled}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '6px 11px',
                borderRadius: '999px',
                border: `1px solid ${isSelected ? 'var(--color-primary)' : 'var(--border-glass)'}`,
                background: isSelected ? 'var(--color-primary-soft)' : 'var(--bg-secondary)',
                color: isSelected ? 'var(--color-primary)' : 'var(--text-main)',
                fontSize: '0.82rem',
                fontWeight: isSelected ? 600 : 500,
                cursor: disabled ? 'not-allowed' : 'pointer',
                transition: 'all 0.15s ease'
              }}
            >
              {isSelected && <Check size={13} strokeWidth={2.5} />}
              <span>{tag}</span>
            </button>
          );
        })}
      </div>
      <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
        {selected.length > 1
          ? `${selected.length} categorias selecionadas: ${selected.join(', ')}`
          : 'Toque para selecionar uma ou mais categorias'}
      </span>
    </div>
  );
};
