import React from 'react';

/** Dois círculos que se cruzam: um para cada pessoa, e a interseção é o que é dos dois. */
export const BrandMark: React.FC<{ size?: number }> = ({ size = 32 }) => (
  <svg width={size} height={size * 0.68} viewBox="0 0 50 34" aria-hidden="true" style={{ flexShrink: 0, display: 'block' }}>
    <circle cx="17" cy="17" r="17" fill="var(--brand-a)" />
    <circle cx="33" cy="17" r="17" fill="var(--brand-b)" />
    <path d="M25 2a17 17 0 0 1 0 30a17 17 0 0 1 0-30z" fill="var(--brand-overlap)" />
  </svg>
);
