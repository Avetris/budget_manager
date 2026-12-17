/** Pure budget calculations, shared by the editor, the services and the unit tests. */

export interface PricedLine {
  price: unknown;
  count: unknown;
}

export interface BudgetTotals {
  subtotal: number;
  vatAmount: number;
  total: number;
}

/** Rounds to cents, avoiding binary float errors such as 1.005 -> 1.00. */
export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** Price x quantity; empty or invalid values count as 0. */
export function lineTotal(line: PricedLine): number {
  return (Number(line.price) || 0) * (Number(line.count) || 0);
}

/** Subtotal of every line, VAT on the rounded subtotal, and the total, all in cents. */
export function computeTotals(lines: PricedLine[], vatRate: unknown): BudgetTotals {
  const subtotal = roundMoney(lines.reduce((acc, line) => acc + lineTotal(line), 0));
  const vatAmount = roundMoney(subtotal * ((Number(vatRate) || 0) / 100));
  return { subtotal, vatAmount, total: roundMoney(subtotal + vatAmount) };
}

/**
 * Next number in the `YYYY-NNN` series of the given year. Numbers in other formats or
 * from other years are ignored; deleted budgets should be included so no number is reused.
 */
export function nextBudgetNumber(existing: string[], date = new Date()): string {
  const year = String(date.getFullYear());
  const max = existing
    .map(n => n.trim().match(/^(\d{4})-(\d+)$/))
    .filter((m): m is RegExpMatchArray => !!m && m[1] === year)
    .reduce((acc, m) => Math.max(acc, Number(m[2])), 0);
  return `${year}-${String(max + 1).padStart(3, '0')}`;
}

/**
 * Asks Cloudinary for a reduced copy (longest side at most `maxSide` px), so less data is
 * downloaded and cached. Other URLs are returned unchanged.
 */
export function cloudinaryResized(url: string, maxSide: number): string {
  if (!url.includes('res.cloudinary.com') || !url.includes('/upload/')) return url;
  return url.replace('/upload/', `/upload/c_limit,w_${maxSide},h_${maxSide},q_auto/`);
}

/**
 * Cloudinary public id of an uploaded asset URL, e.g.
 * https://res.cloudinary.com/x/image/upload/v123/folder/abc.jpg -> folder/abc
 */
export function cloudinaryPublicId(url: string): string | undefined {
  const match = url.match(/\/upload\/(?:[^/]+\/)*?v\d+\/(.+)\.[a-z0-9]+$/i);
  return match ? match[1] : undefined;
}
