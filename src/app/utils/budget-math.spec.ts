import { cloudinaryPublicId, computeTotals, lineTotal, nextBudgetNumber, roundMoney } from './budget-math';

describe('budget math', () => {
  describe('roundMoney', () => {
    it('rounds to cents, including binary float edge cases', () => {
      expect(roundMoney(1.005)).toBe(1.01);
      expect(roundMoney(0.1 + 0.2)).toBe(0.3);
      expect(roundMoney(1304.7299999)).toBe(1304.73);
      expect(roundMoney(-2.345)).toBe(-2.34);
    });
  });

  describe('lineTotal', () => {
    it('multiplies price by quantity, accepting decimals and strings', () => {
      expect(lineTotal({ price: 12.5, count: 354.64 })).toBeCloseTo(4433, 6);
      expect(lineTotal({ price: '10', count: '2.5' })).toBe(25);
    });

    it('treats empty or invalid values as zero', () => {
      expect(lineTotal({ price: null, count: 3 })).toBe(0);
      expect(lineTotal({ price: 5, count: 'abc' })).toBe(0);
      expect(lineTotal({ price: undefined, count: undefined })).toBe(0);
    });
  });

  describe('computeTotals', () => {
    it('matches the budget verified by hand in the app (6,213.00 + 21% VAT)', () => {
      const totals = computeTotals(
        [
          { price: 12.5, count: 354.64 },
          { price: 1780, count: 1 },
        ],
        21
      );
      expect(totals).toEqual({ subtotal: 6213, vatAmount: 1304.73, total: 7517.73 });
    });

    it('works with no lines and with a 0% or missing VAT rate', () => {
      expect(computeTotals([], 21)).toEqual({ subtotal: 0, vatAmount: 0, total: 0 });
      expect(computeTotals([{ price: 100, count: 1 }], 0)).toEqual({ subtotal: 100, vatAmount: 0, total: 100 });
      expect(computeTotals([{ price: 100, count: 1 }], null)).toEqual({ subtotal: 100, vatAmount: 0, total: 100 });
    });

    it('applies VAT to the rounded subtotal so the PDF lines add up', () => {
      const totals = computeTotals([{ price: 0.333, count: 3 }], 10);
      expect(totals.subtotal).toBe(1);
      expect(totals.vatAmount).toBe(0.1);
      expect(totals.total).toBe(1.1);
    });
  });

  describe('nextBudgetNumber', () => {
    const date = new Date(2026, 5, 1);

    it('starts the series at 001', () => {
      expect(nextBudgetNumber([], date)).toBe('2026-001');
    });

    it('continues after the highest number of the same year', () => {
      expect(nextBudgetNumber(['2026-001', '2026-007', '2026-003'], date)).toBe('2026-008');
    });

    it('ignores other years and hand-written numbers', () => {
      expect(nextBudgetNumber(['2025-099', 'PRES-12', ' 2026-002 ', ''], date)).toBe('2026-003');
    });

    it('keeps counting past 999', () => {
      expect(nextBudgetNumber(['2026-999'], date)).toBe('2026-1000');
    });
  });

  describe('cloudinaryPublicId', () => {
    it('extracts the public id, with or without folders and transformations', () => {
      expect(cloudinaryPublicId('https://res.cloudinary.com/demo/image/upload/v1712345/abc123.jpg')).toBe('abc123');
      expect(
        cloudinaryPublicId('https://res.cloudinary.com/demo/image/upload/v1712345/budget_manager/c1/b1/photo.png')
      ).toBe('budget_manager/c1/b1/photo');
      expect(
        cloudinaryPublicId('https://res.cloudinary.com/demo/image/upload/c_limit,w_400/v1712345/abc123.webp')
      ).toBe('abc123');
    });

    it('returns undefined for URLs that are not Cloudinary uploads', () => {
      expect(cloudinaryPublicId('https://example.com/logo.png')).toBeUndefined();
    });
  });
});
