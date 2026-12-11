import { Injectable } from '@angular/core';
import { Client } from '../models/client.model';
import { CatalogDocs } from '@utils/const';
import { CatalogService } from './catalog.service';

@Injectable({ providedIn: 'root' })
export class ClientService extends CatalogService<Client> {
  protected readonly catalogName = CatalogDocs.Clients;
  readonly clients = this.items;

  protected sort(a: Client, b: Client): number {
    return a.name.localeCompare(b.name, 'es');
  }
}
