import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@jsverse/transloco';
import type { TDocumentDefinitions } from 'pdfmake/interfaces';
import es from '../../../../public/i18n/es.json';
import { BudgetContent, BudgetTask } from '@core/models/budget.model';
import { Company } from '@core/models/company.model';
import { GeneratorService, PdfSource } from './generator.service';

const task = (title: string, price: number, count: number): BudgetTask => ({
  title,
  description: `${title} description`,
  price,
  count,
  unit: 'm2',
});

const company: Omit<Company, 'id'> = {
  name: 'Demo Reformas S.L.',
  nif: 'B00000000',
  icon: '',
  web: 'www.example.test',
  street: 'C/ Ejemplo 1',
  city: 'Bilbao',
  phone: '900 000 000',
  email: 'info@example.test',
  header: ['PINTURA', ''],
  conditions: 'Condition one.\n\nCondition two.',
  garanty: '',
};

function budget(overrides: Partial<BudgetContent> = {}): BudgetContent {
  return {
    number: '2026-001',
    date: '2026-03-15',
    client: { id: 'c1', name: 'Cliente Uno', nif: '12345678Z', isCompany: false, phone: '600 000 000' },
    groups: [{ name: 'Fachada', tasks: [task('Pintar', 12.5, 354.64), task('Hidden', 10, 0)] }],
    ungroupedTasks: [task('Andamio', 1780, 1)],
    vatRate: 21,
    subtotal: 6213,
    vatAmount: 1304.73,
    total: 7517.73,
    ...overrides,
  };
}

describe('GeneratorService', () => {
  let service: GeneratorService;
  const build = (source: PdfSource): Promise<TDocumentDefinitions> =>
    (service as unknown as { buildDocument(s: PdfSource): Promise<TDocumentDefinitions> }).buildDocument(source);
  const textOf = (doc: TDocumentDefinitions) => JSON.stringify(doc.content);

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [
        TranslocoTestingModule.forRoot({
          langs: { es },
          translocoConfig: { availableLangs: ['es'], defaultLang: 'es' },
          preloadLangs: true,
        }),
      ],
      providers: [provideZonelessChangeDetection()],
    });
    service = TestBed.inject(GeneratorService);
  });

  it('lists groups first, then the other tasks under their own heading', async () => {
    const text = textOf(await build({ budget: budget(), company }));
    const group = text.indexOf('FACHADA');
    const other = text.indexOf(es.pdf.other_tasks);
    expect(group).toBeGreaterThan(-1);
    expect(other).toBeGreaterThan(group);
    expect(text.indexOf('Andamio')).toBeGreaterThan(other);
  });

  it('skips the "other tasks" heading when there are no groups', async () => {
    const text = textOf(await build({ budget: budget({ groups: [] }), company }));
    expect(text).toContain('Andamio');
    expect(text).not.toContain(es.pdf.other_tasks);
  });

  it('leaves out lines with quantity 0', async () => {
    const text = textOf(await build({ budget: budget(), company }));
    expect(text).toContain('Pintar');
    expect(text).not.toContain('Hidden');
  });

  it('prints the stored totals in euros', async () => {
    // Normalise non-breaking spaces and thousands separators (they vary between ICU versions).
    const text = textOf(await build({ budget: budget(), company }))
      .replace(/\u00a0|\u202f/g, ' ')
      .replace(/(\d)\.(\d{3})/g, '$1$2');
    expect(text).toContain('6213,00 €');
    expect(text).toContain('1304,73 €');
    expect(text).toContain('7517,73 €');
  });

  it('shows the client phone even without an address', async () => {
    const text = textOf(await build({ budget: budget(), company }));
    expect(text).toContain('600 000 000');
  });

  it('adds conditions on a new page and skips an empty warranty', async () => {
    const doc = await build({ budget: budget(), company });
    const text = textOf(doc);
    expect(text).toContain('Condition one.');
    expect(text).toContain('Condition two.');
    expect(text).not.toContain(`${es.pdf.warranty}:`);
  });

  it('still builds the PDF when the logo and photos cannot be loaded', async () => {
    spyOn(window, 'fetch').and.rejectWith(new Error('offline'));
    const doc = await build({
      budget: budget({ images: ['https://res.cloudinary.com/x/image/upload/v1/a.jpg'] }),
      company: { ...company, icon: 'https://res.cloudinary.com/x/image/upload/v1/logo.png' },
    });
    const text = textOf(doc);
    expect(text).not.toContain('"image"');
    expect(text).not.toContain(`${es.pdf.annex}:`);
  });

  it('renders a real PDF file with the lazily loaded pdfmake', async () => {
    const target = { closed: false, location: { href: '' }, close: () => {} } as unknown as Window;
    await service.generate({ budget: budget(), company }, { kind: 'open', target });
    const href = (target as unknown as { location: { href: string } }).location.href;
    expect(href).toMatch(/^blob:/);
    const bytes = new Uint8Array(await (await fetch(href)).arrayBuffer());
    expect(String.fromCharCode(...bytes.slice(0, 5))).toBe('%PDF-');
  });
});
