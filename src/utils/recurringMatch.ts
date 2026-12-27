import type { RawExpense, RawRecurringRule } from '../services/api';

function normalizeText(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasWholePhraseMatch(text: string, phrase: string): boolean {
  if (!text || !phrase) return false;
  if (text === phrase) return true;
  const escaped = escapeRegExp(phrase);
  const regex = new RegExp(`(^|[^a-z0-9])${escaped}($|[^a-z0-9])`, 'i');
  return regex.test(text);
}

function isInstallmentDescription(desc: string): boolean {
  return /\(\d{1,2}\/\d{1,2}\)\s*$/.test(desc.trim());
}

export interface MatchableTransaction {
  id: string;
  description: string;
  value: number;
  installmentGroupId?: string;
}

/**
 * Encontra a transação que efetivamente baixou uma regra recorrente no mês,
 * evitando falsos positivos (ex.: substring dentro de outro nome como "Claudete"
 * para a regra "Claude", compras parceladas ou valores totalmente incompatíveis).
 */
export function findMatchingTransactionForRule<T extends MatchableTransaction>(
  rule: RawRecurringRule,
  transactions: T[],
  alreadyMatchedIds: Set<string>
): T | undefined {
  const ruleDesc = normalizeText(String(rule.Descrição || rule.desc || ''));
  if (!ruleDesc) return undefined;

  const estimatedRaw = rule.ValorEstimado ?? rule['Valor Estimado'] ?? 0;
  const estimatedValue = typeof estimatedRaw === 'number' ? estimatedRaw : parseFloat(String(estimatedRaw)) || 0;
  const isVariable = String(rule.Tipo || rule.tipo || '').toLowerCase().includes('vari');

  const candidates = transactions.filter((tx) => {
    if (alreadyMatchedIds.has(tx.id)) return false;
    if (tx.value <= 0) return false;
    if (tx.installmentGroupId && String(tx.installmentGroupId).trim() !== '') return false;
    const normDesc = normalizeText(tx.description);
    const hasRecurringNotePrefix = normDesc.startsWith(`${ruleDesc} — `) || normDesc.startsWith(`${ruleDesc} - `);
    if (!hasRecurringNotePrefix && isInstallmentDescription(tx.description)) return false;
    return true;
  });

  // 1ª prioridade: correspondência exata de descrição ou confirmação com observação ("Regra — Observação")
  const exactMatch = candidates.find((tx) => {
    const normDesc = normalizeText(tx.description);
    return normDesc === ruleDesc || normDesc.startsWith(`${ruleDesc} — `) || normDesc.startsWith(`${ruleDesc} - `);
  });
  if (exactMatch) return exactMatch;

  // 2ª prioridade: correspondência por palavra/frase inteira (nunca substring parcial no meio de outra palavra)
  const phraseMatches = candidates.filter((tx) => {
    const expDesc = normalizeText(tx.description);
    if (!hasWholePhraseMatch(expDesc, ruleDesc)) return false;

    // Para regras fixas com valor previsto, evita casar um lançamento com valor totalmente fora da realidade (ex.: R$ 10 vs R$ 110)
    if (!isVariable && estimatedValue > 0) {
      const ratio = tx.value / estimatedValue;
      if (ratio < 0.35 || ratio > 3) return false;
    }

    return true;
  });

  if (phraseMatches.length === 0) return undefined;

  // Se houver mais de um candidato, escolhe o de valor mais próximo do previsto
  if (estimatedValue > 0 && phraseMatches.length > 1) {
    return [...phraseMatches].sort(
      (a, b) => Math.abs(a.value - estimatedValue) - Math.abs(b.value - estimatedValue)
    )[0];
  }

  return phraseMatches[0];
}

export function rawExpenseToMatchable(exp: RawExpense): MatchableTransaction {
  const valRaw = exp.Valor !== undefined ? exp.Valor : exp.valor;
  const value = typeof valRaw === 'number' ? valRaw : parseFloat(String(valRaw || 0)) || 0;
  return {
    id: String(exp.ID || exp.id || ''),
    description: String(exp.Descrição || exp.desc || ''),
    value,
    installmentGroupId: String(exp['ID Parcelamento'] || '')
  };
}
