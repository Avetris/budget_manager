export const Collections = {
    Company: 'companies',
    /** Per-company single-document catalogs: catalog/tasks and catalog/clients. */
    Catalog: 'catalog',
    Budgets: 'budgets',
    Versions: 'versions',
    Users: 'user',
    UsersTemp: 'user_temp',
    DeletedImages: 'deleted_images',
}

export const CatalogDocs = {
    Tasks: 'tasks',
    Clients: 'clients',
}

/** Bump when the PDF layout changes. Stored in every saved version. */
export const PDF_RENDERER_VERSION = 1;
