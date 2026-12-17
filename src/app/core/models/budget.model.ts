import { Client } from "@core/models/client.model"
import { Company } from "@core/models/company.model"
import { TaskUnit } from "@core/models/task.model"

export interface BudgetTask {
    taskId?: string;
    title: string;
    description: string;
    price: number;
    unit: TaskUnit;
    count: number;
}

export interface BudgetGroup {
    name: string;
    tasks: BudgetTask[];
}

export type BudgetStatus = 'draft' | 'sent' | 'accepted' | 'rejected';
export const BUDGET_STATUSES: BudgetStatus[] = ['draft', 'sent', 'accepted', 'rejected'];

/** Editable content of a budget: everything needed to render its PDF. */
export interface BudgetContent {
    number: string;
    client: Client;
    date: string;
    groups: BudgetGroup[];
    ungroupedTasks: BudgetTask[];
    images?: string[];
    vatRate: number;
    subtotal: number;
    vatAmount: number;
    total: number;
}

/**
 * Stored at companies/{companyId}/budgets/{id}.
 * `updatedAt` (server time, millis once read) drives the incremental sync:
 * only documents changed since the last sync are read from the server.
 * Deleting removes the versions and leaves only a marker ({ number, deleted: true }) so
 * other devices learn about it and the number is never reused.
 */
export interface Budget extends BudgetContent {
    id: string;
    companyId: string;
    status: BudgetStatus;
    versionCount?: number;
    /** Photos and logos used by this budget's saved versions; they are kept while listed. */
    versionImages?: string[];
    createdAt?: number;
    updatedAt?: number;
    deleted?: boolean;
}

/**
 * A frozen copy of a budget and of the company data used to render it, stored at
 * companies/{companyId}/budgets/{budgetId}/versions/{id}. It holds data (a few KB),
 * not the PDF (often several MB), and the PDF is rebuilt from it on demand.
 */
export interface BudgetVersion {
    id: string;
    version: number;
    createdAt: number;
    createdBy: string;
    lang: string;
    /** Increment if the PDF layout changes in a way old snapshots must know about. */
    renderer: number;
    budget: BudgetContent & { status: BudgetStatus };
    company: Omit<Company, 'id'>;
}
