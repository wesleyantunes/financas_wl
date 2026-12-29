import React from 'react';

export interface SegmentedOption<T extends string | number> {
  value: T;
  label: string;
  icon?: React.ReactNode;
  count?: number;
}

interface SegmentedProps<T extends string | number> {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  style?: React.CSSProperties;
}

/** Seletor único usado em todas as telas para alternar entre visões. */
export function Segmented<T extends string | number>({ options, value, onChange, label, style }: SegmentedProps<T>) {
  return (
    <div className="segmented" role="group" aria-label={label} style={style}>
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          aria-pressed={opt.value === value}
          onClick={() => onChange(opt.value)}
        >
          {opt.icon}
          <span>{opt.label}</span>
          {opt.count ? <span className="segmented-count">{opt.count}</span> : null}
        </button>
      ))}
    </div>
  );
}
