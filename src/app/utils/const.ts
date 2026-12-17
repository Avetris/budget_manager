export const Collections = {
    Company: 'companies',
    /** Per-company single-document catalogs: catalog/tasks and catalog/clients. */
    Catalog: 'catalog',
    Budgets: 'budgets',
    Versions: 'versions',
    Users: 'user',
    UsersTemp: 'user_temp',
}

export const CatalogDocs = {
    Tasks: 'tasks',
    Clients: 'clients',
}

/** Bump when the PDF layout changes. Stored in every saved version. */
export const PDF_RENDERER_VERSION = 1;

/** Workflow that copies user access into auth claims; the admin page links to it. */
export const CLAIMS_SYNC_WORKFLOW_URL = 'https://github.com/Avetris/budget_manager/actions/workflows/sync-claims.yml';
