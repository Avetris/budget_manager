import { Injectable } from '@angular/core';
import { Task } from '../models/task.model';
import { CatalogDocs } from '@utils/const';
import { CatalogService } from './catalog.service';

@Injectable({ providedIn: 'root' })
export class TaskService extends CatalogService<Task> {
  protected readonly catalogName = CatalogDocs.Tasks;
  readonly tasks = this.items;

  protected sort(a: Task, b: Task): number {
    return a.title.localeCompare(b.title, 'es');
  }
}
