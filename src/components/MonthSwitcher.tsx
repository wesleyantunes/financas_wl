import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEscape } from '../utils/useEscape';

interface MonthSwitcherProps {
  value: string;
  min: string;
  onChange: (month: string) => void;
}

const MONTHS = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const LONG = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

const toKey = (year: number, monthIndex: number) => `${year}-${String(monthIndex + 1).padStart(2, '0')}`;

/** Mês do app inteiro: setas para andar um mês, toque no nome para pular direto. */
export const MonthSwitcher: React.FC<MonthSwitcherProps> = ({ value, min, onChange }) => {
  const [year, month] = value.split('-').map(Number);
  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState(year);
  const rootRef = useRef<HTMLDivElement>(null);

  useEscape(() => setOpen(false));

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  const step = (delta: number) => {
    const d = new Date(year, month - 1 + delta, 1);
    onChange(toKey(d.getFullYear(), d.getMonth()));
  };

  return (
    <div className="month-switcher" ref={rootRef}>
      <button type="button" className="icon-btn" onClick={() => step(-1)} disabled={value <= min} aria-label="Mês anterior">
        <ChevronLeft size={18} />
      </button>
      <button
        type="button"
        className="month-label"
        aria-expanded={open}
        aria-label={`${LONG[month - 1]} de ${year}. Escolher outro mês`}
        onClick={() => {
          setViewYear(year);
          setOpen((o) => !o);
        }}
      >
        <span className="month-long">{LONG[month - 1]}</span>
        <span className="month-short">{MONTHS[month - 1]}</span> {year}
      </button>
      <button type="button" className="icon-btn" onClick={() => step(1)} aria-label="Próximo mês">
        <ChevronRight size={18} />
      </button>

      {open && (
        <div className="month-popover">
          <div className="month-popover-head">
            <button type="button" className="icon-btn" onClick={() => setViewYear((y) => y - 1)} disabled={toKey(viewYear - 1, 11) < min} aria-label="Ano anterior">
              <ChevronLeft size={16} />
            </button>
            <strong>{viewYear}</strong>
            <button type="button" className="icon-btn" onClick={() => setViewYear((y) => y + 1)} aria-label="Próximo ano">
              <ChevronRight size={16} />
            </button>
          </div>
          <div className="month-grid">
            {MONTHS.map((label, i) => {
              const key = toKey(viewYear, i);
              return (
                <button
                  key={key}
                  type="button"
                  disabled={key < min}
                  aria-label={`${LONG[i]} de ${viewYear}`}
                  aria-pressed={key === value}
                  onClick={() => {
                    onChange(key);
                    setOpen(false);
                  }}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
