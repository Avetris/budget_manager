import { inject, Injectable } from '@angular/core';
import { BudgetContent, BudgetTask } from '@core/models/budget.model';
import { Client } from '@core/models/client.model';
import { Company } from '@core/models/company.model';
import { TranslocoService } from '@jsverse/transloco';
import type { Content, TableCell, TDocumentDefinitions } from 'pdfmake/interfaces';

export interface PdfSource {
  budget: BudgetContent;
  company: Omit<Company, 'id'>;
}

export type PdfOutput = { kind: 'open'; target: Window | null } | { kind: 'download' };

type PdfMake = typeof import('pdfmake/build/pdfmake');

const IMAGE_MAX_SIDE = 1400;
const LOGO_MAX_SIDE = 400;

@Injectable({ providedIn: 'root' })
export class GeneratorService {
  private readonly transloco = inject(TranslocoService);
  private pdfMakePromise?: Promise<PdfMake>;

  /**
   * pdfmake and its fonts are ~2 MB, so they are loaded on first use instead of
   * being part of the initial bundle. The service worker caches the chunk for offline use.
   */
  private loadPdfMake(): Promise<PdfMake> {
    this.pdfMakePromise ??= Promise.all([
      import('pdfmake/build/pdfmake'),
      import('pdfmake/build/vfs_fonts'),
    ]).then(([pdfMakeModule, fontsModule]) => {
      const pdfMake = ((pdfMakeModule as { default?: PdfMake }).default ?? pdfMakeModule) as PdfMake;
      const vfs = (fontsModule as { default?: unknown }).default ?? fontsModule;
      pdfMake.addVirtualFileSystem(vfs as Parameters<PdfMake['addVirtualFileSystem']>[0]);
      return pdfMake;
    });
    return this.pdfMakePromise;
  }

  /** Call from the click handler, before any await, so the popup is not blocked. */
  openPreviewWindow(): Window | null {
    const win = window.open('', '_blank');
    if (win) {
      win.document.title = this.t('pdf.generating');
      win.document.body.innerHTML = `<p style="font-family:sans-serif;padding:24px">${this.t('pdf.generating')}</p>`;
    }
    return win;
  }

  async generate(source: PdfSource, output: PdfOutput, fileName?: string): Promise<void> {
    try {
      const [pdfMake, docDefinition] = await Promise.all([this.loadPdfMake(), this.buildDocument(source)]);
      const blob = await pdfMake.createPdf(docDefinition).getBlob();
      const url = URL.createObjectURL(blob);
      const name = `${fileName ?? source.budget.number}.pdf`;

      if (output.kind === 'open' && output.target && !output.target.closed) {
        output.target.location.href = url;
      } else {
        const a = document.createElement('a');
        a.href = url;
        a.download = name;
        a.click();
      }
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (error) {
      if (output.kind === 'open') output.target?.close();
      throw error;
    }
  }

  private async buildDocument({ budget, company }: PdfSource): Promise<TDocumentDefinitions> {
    const [logo, images] = await Promise.all([
      company.icon ? this.loadImage(company.icon, LOGO_MAX_SIDE, 'image/png').catch(() => '') : Promise.resolve(''),
      Promise.all((budget.images ?? []).map(url => this.loadImage(url, IMAGE_MAX_SIDE, 'image/jpeg').catch(() => ''))),
    ]);
    const validImages = images.filter(Boolean);

    return {
      pageSize: 'A4',
      pageMargins: [30, 20, 30, 40],
      info: { title: `${this.t('pdf.num_budget')} ${budget.number}`, author: company.name },
      defaultStyle: { font: 'Roboto', fontSize: 9, color: '#1e293b', lineHeight: 1.3 },
      footer: (currentPage: number, pageCount: number): Content => ({
        margin: [40, 10, 40, 0],
        columns: [
          { text: `${company.name} — ${this.t('pdf.num_budget')} ${budget.number}`, fontSize: 8, color: '#64748b' },
          { text: this.t('pdf.page', { currentPage, pageCount }), fontSize: 8, color: '#64748b', alignment: 'right' },
        ],
      }),
      styles: {
        headerTitle: { fontSize: 11, bold: true },
        sectionTitle: { fontSize: 10, bold: true, margin: [0, 0, 0, 14] },
        tableHeader: { bold: true, alignment: 'center', fillColor: '#f8fafc' },
        rightAlign: { alignment: 'right' },
        centerAlign: { alignment: 'center' },
      },
      content: [
        this.buildHeader(company, logo),
        this.buildClientAndBudgetInfo(budget, budget.client),
        this.buildTasksTable(budget),
        this.buildTotalsTable(budget),
        ...(company.conditions
          ? [{ text: '', pageBreak: 'before' as const }, this.buildTextSection('pdf.conditions', company.conditions)]
          : []),
        ...(company.garanty
          ? [{ text: '', pageBreak: 'before' as const }, this.buildTextSection('pdf.warranty', company.garanty)]
          : []),
        ...(validImages.length > 0
          ? [{ text: '', pageBreak: 'before' as const }, ...this.buildImagesGridSection(validImages)]
          : []),
      ],
    };
  }

  private t(key: string, params?: Record<string, unknown>): string {
    return this.transloco.translate(key, params);
  }

  private buildHeader(company: Omit<Company, 'id'>, logo: string): Content {
    const activities: Content[] = (company.header || [])
      .filter(line => line.trim())
      .map(activity => ({ text: activity.toUpperCase(), fontSize: 7, bold: true, alignment: 'center', margin: [0, 1, 0, 1] }));

    const left: Content[] = [];
    if (logo) left.push({ image: logo, fit: [90, 70], margin: [0, 0, 0, 6] });
    left.push({ text: company.name, style: 'headerTitle' }, { text: `${this.t('pdf.nif')}: ${company.nif || '-'}` });
    if (company.street) left.push({ text: company.street });
    if (company.city) left.push({ text: company.city });
    if (company.phone) left.push({ text: `${this.t('pdf.phone')}: ${company.phone}` });
    if (company.email) left.push({ text: `${this.t('pdf.email')}: ${company.email}` });
    if (company.web) left.push({ text: company.web });

    const right: Content =
      activities.length > 0
        ? {
            table: { widths: ['*'], body: [[{ stack: activities, margin: [6, 6, 6, 6] }]] },
            layout: {
              hLineWidth: () => 0.5,
              vLineWidth: () => 0.5,
              hLineColor: () => '#cbd5e1',
              vLineColor: () => '#cbd5e1',
            },
          }
        : { text: '' };

    return {
      margin: [0, 0, 0, 20],
      columns: [
        { width: '60%', stack: left },
        { width: '40%', margin: [10, 0, 0, 0], stack: [right] },
      ],
    };
  }

  private buildClientAndBudgetInfo(budget: BudgetContent, client: Client): Content {
    const clientStack: Content[] = [{ text: client.name, bold: true }];
    if (client.nif) {
      clientStack.push({ text: `${this.t(client.isCompany ? 'pdf.nif' : 'pdf.dni')}: ${client.nif}`, bold: true });
    }
    if (client.address) clientStack.push({ text: client.address });
    if (client.phone) clientStack.push({ text: `${this.t('pdf.phone')}: ${client.phone}` });
    if (client.email) clientStack.push({ text: `${this.t('pdf.email')}: ${client.email}`, color: '#475569' });

    const date = new Date(budget.date).toLocaleDateString('es-ES', { year: 'numeric', month: '2-digit', day: '2-digit' });

    return {
      margin: [0, 0, 0, 20],
      table: {
        widths: ['50%', '50%'],
        body: [
          [
            {
              stack: [
                { text: `${this.t('pdf.num_budget').toUpperCase()}: ${budget.number}`, bold: true },
                { text: `${this.t('pdf.date').toUpperCase()}: ${date}` },
              ],
            },
            { stack: clientStack },
          ],
        ],
      },
      layout: 'noBorders',
    };
  }

  private buildTasksTable(budget: BudgetContent): Content {
    const body: TableCell[][] = [
      [
        { text: this.t('pdf.description'), style: 'tableHeader' },
        { text: this.t('pdf.quantity'), style: 'tableHeader' },
        { text: this.t('pdf.price'), style: 'tableHeader' },
        { text: this.t('pdf.total'), style: 'tableHeader' },
      ],
    ];

    for (const group of budget.groups ?? []) {
      const tasks = (group.tasks || []).filter(t => t.count > 0);
      if (tasks.length === 0) continue;

      body.push([
        { text: group.name.toUpperCase(), bold: true, fillColor: '#f1f5f9', colSpan: 4, margin: [2, 4, 2, 4] },
        {}, {}, {},
      ]);
      tasks.forEach(task => body.push(this.buildTaskRow(task, true)));

      const groupTotal = tasks.reduce((acc, t) => acc + t.price * t.count, 0);
      body.push([
        {
          text: `${this.t('pdf.subtotal')} ${group.name}:`,
          bold: true, alignment: 'right', fontSize: 8, color: '#475569', colSpan: 3, margin: [0, 2, 4, 4],
        },
        {}, {},
        { text: this.formatCurrency(groupTotal), bold: true, alignment: 'right', fontSize: 8, margin: [0, 2, 0, 4] },
      ]);
    }

    const activeUngrouped = (budget.ungroupedTasks ?? []).filter(t => t.count > 0);
    if (activeUngrouped.length > 0 && body.length > 1) {
      body.push([
        { text: this.t('pdf.other_tasks'), bold: true, fillColor: '#f8fafc', colSpan: 4, margin: [2, 4, 2, 4] },
        {}, {}, {},
      ]);
    }
    activeUngrouped.forEach(task => body.push(this.buildTaskRow(task, false)));

    return {
      margin: [0, 0, 0, 20],
      table: { headerRows: 1, widths: ['*', 45, 60, 65], body, dontBreakRows: true },
      layout: 'lightHorizontalLines',
    };
  }

  private buildTaskRow(task: BudgetTask, isGrouped: boolean): TableCell[] {
    const unit = this.t(`tasks.units_short.${task.unit || 'ud'}`);
    return [
      {
        stack: [
          { text: task.title, bold: true, decoration: 'underline' },
          ...(task.description ? [{ text: task.description, margin: [0, 2, 0, 0] as [number, number, number, number] }] : []),
        ],
        margin: [isGrouped ? 10 : 0, 0, 0, 0],
      },
      { text: `${task.count} ${unit}`, style: 'centerAlign' },
      { text: this.formatCurrency(task.price), style: 'rightAlign' },
      { text: this.formatCurrency(task.price * task.count), style: 'rightAlign' },
    ];
  }

  private buildTotalsTable(budget: BudgetContent): Content {
    return {
      unbreakable: true,
      columns: [
        { width: '*', text: '' },
        {
          width: 220,
          table: {
            widths: ['*', 'auto'],
            body: [
              [
                { text: `${this.t('pdf.price_base')}:`, bold: true, alignment: 'right' },
                { text: this.formatCurrency(budget.subtotal), alignment: 'right' },
              ],
              [
                { text: `${this.t('pdf.iva', { iva: budget.vatRate })}:`, bold: true, alignment: 'right' },
                { text: this.formatCurrency(budget.vatAmount), alignment: 'right' },
              ],
              [
                { text: `${this.t('pdf.price_total')}:`, bold: true, alignment: 'right', fontSize: 11 },
                { text: this.formatCurrency(budget.total), bold: true, alignment: 'right', fontSize: 11 },
              ],
            ],
          },
          layout: 'noBorders',
        },
      ],
    };
  }

  private buildTextSection(titleKey: string, text: string): Content {
    const paragraphs = text
      .split('\n')
      .filter(p => p.trim().length > 0)
      .map(p => ({ text: p, margin: [0, 0, 0, 8] as [number, number, number, number] }));
    return { stack: [{ text: `${this.t(titleKey)}:`, style: 'sectionTitle' }, ...paragraphs] };
  }

  private buildImagesGridSection(images: string[]): Content[] {
    const rows: TableCell[][] = [];
    for (let i = 0; i < images.length; i += 2) {
      rows.push(
        [images[i], images[i + 1]].map(img =>
          img ? { image: img, fit: [250, 220] as [number, number], alignment: 'center' as const, margin: [0, 5, 0, 5] as [number, number, number, number] } : { text: '' }
        )
      );
    }
    return [
      { text: `${this.t('pdf.annex')}:`, style: 'sectionTitle' },
      { table: { widths: ['50%', '50%'], body: rows, dontBreakRows: true }, layout: 'noBorders' },
    ];
  }

  private formatCurrency(amount: number): string {
    return new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', useGrouping: true }).format(amount || 0);
  }

  /** Asks Cloudinary for an already reduced image, so less data is downloaded and cached. */
  private cloudinaryUrl(url: string, maxSide: number): string {
    if (!url.includes('res.cloudinary.com') || !url.includes('/upload/')) return url;
    return url.replace('/upload/', `/upload/c_limit,w_${maxSide},h_${maxSide},q_auto/`);
  }

  /**
   * Downloads with fetch (so the service worker can serve it offline), downsizes, and
   * re-encodes it. Photos as JPEG keep the PDF small; full-size PNG made it huge.
   */
  private async loadImage(url: string, maxSide: number, type: 'image/jpeg' | 'image/png'): Promise<string> {
    const response = await fetch(this.cloudinaryUrl(url, maxSide), { mode: 'cors' });
    if (!response.ok) throw new Error(`Image ${url} returned ${response.status}`);
    const bitmap = await createImageBitmap(await response.blob());
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext('2d')!;
    if (type === 'image/jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return canvas.toDataURL(type, 0.82);
  }
}
