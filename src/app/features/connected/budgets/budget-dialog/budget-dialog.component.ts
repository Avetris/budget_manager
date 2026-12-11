import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { TranslocoModule } from '@jsverse/transloco';
import { MatIconModule } from '@angular/material/icon';
import { MatCheckboxModule } from '@angular/material/checkbox';
import {
  AbstractControl,
  FormArray,
  FormBuilder,
  FormGroup,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { toSignal } from '@angular/core/rxjs-interop';
import { CurrencyPipe, NgTemplateOutlet } from '@angular/common';
import { TextFieldModule } from '@angular/cdk/text-field';
import { MatButtonModule } from '@angular/material/button';
import { MatExpansionModule } from '@angular/material/expansion';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTooltipModule } from '@angular/material/tooltip';

import { Budget, BudgetContent, BudgetGroup, BudgetTask } from '@core/models/budget.model';
import { Client } from '@core/models/client.model';
import { TASK_UNITS, TaskUnit } from '@core/models/task.model';
import { ClientService } from '@core/services/client.service';
import { TaskService } from '@core/services/task.service';
import { BudgetService } from '@core/services/budget.service';
import { BudgetStorageService } from '@core/services/budget-storage.service';
import { CompanyService } from '@core/services/company.service';
import { GeneratorService } from '@core/services/generator.service';
import { NetworkService } from '@core/services/network.service';
import { NotifyService } from '@core/services/notify.service';
import { roundMoney } from '@core/services/firestore-utils';

export interface BudgetDialogData {
  budget: Budget;
  /** Opens a copy of `budget` as a new draft. */
  duplicate?: boolean;
}

type TaskForm = FormGroup;

@Component({
  selector: 'app-budget-dialog',
  imports: [
    CurrencyPipe,
    NgTemplateOutlet,
    ReactiveFormsModule,
    TextFieldModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatButtonModule,
    MatIconModule,
    MatCheckboxModule,
    MatExpansionModule,
    MatProgressBarModule,
    MatProgressSpinnerModule,
    MatTooltipModule,
    TranslocoModule,
  ],
  templateUrl: './budget-dialog.component.html',
  styleUrl: './budget-dialog.component.scss',
})
export class BudgetDialogComponent implements OnInit {
  private fb = inject(FormBuilder).nonNullable;
  private dialogRef = inject(MatDialogRef<BudgetDialogComponent>);

  readonly clientService = inject(ClientService);
  readonly taskService = inject(TaskService);
  readonly budgetService = inject(BudgetService);
  readonly companyService = inject(CompanyService);
  readonly storageService = inject(BudgetStorageService);
  readonly generator = inject(GeneratorService);
  readonly network = inject(NetworkService);
  readonly notify = inject(NotifyService);
  readonly data = inject<BudgetDialogData | null>(MAT_DIALOG_DATA, { optional: true });

  readonly units = TASK_UNITS;
  readonly vatRates = [21, 10, 4, 0];

  /** The budget being edited (null when creating or duplicating). */
  readonly editing: Budget | null = this.data && !this.data.duplicate ? this.data.budget : null;
  readonly isEditing = !!this.editing;

  isSaving = signal<boolean>(false);

  selectedFiles: File[] = [];
  previewImageUrls = signal<string[]>([]);
  existingImages = signal<string[]>([]);

  form = this.fb.group({
    number: [this.budgetService.nextNumber(), [Validators.required, (c: AbstractControl) => this.uniqueNumber(c)]],
    client: [null as Client | null, [Validators.required]],
    date: [new Date().toISOString().substring(0, 10), [Validators.required]],
    vatRate: [21, [Validators.required]],
    ungroupedTasks: this.fb.array<TaskForm>([]),
    groups: this.fb.array<FormGroup>([]),
  });

  private readonly formValue = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });

  readonly totals = computed(() => {
    this.formValue();
    const lineTotal = (c: AbstractControl) =>
      (Number(c.get('price')?.value) || 0) * (Number(c.get('count')?.value) || 0);
    let subtotal = this.ungroupedTasks.controls.reduce((acc, c) => acc + lineTotal(c), 0);
    for (const g of this.groups.controls) {
      subtotal += (g.get('tasks') as FormArray).controls.reduce((acc, c) => acc + lineTotal(c), 0);
    }
    subtotal = roundMoney(subtotal);
    const vatAmount = roundMoney(subtotal * ((Number(this.form.controls.vatRate.value) || 0) / 100));
    return { subtotal, vatAmount, total: roundMoney(subtotal + vatAmount) };
  });

  readonly clientComparisonFunction = (option: Client | null, value: Client | null): boolean =>
    !!option && !!value && option.id === value.id;

  get ungroupedTasks(): FormArray<TaskForm> {
    return this.form.controls.ungroupedTasks;
  }

  get groups(): FormArray<FormGroup> {
    return this.form.controls.groups;
  }

  ngOnInit(): void {
    const source = this.data?.budget;
    if (!source) return;

    this.existingImages.set([...(source.images ?? [])]);
    this.form.patchValue({
      number: this.data?.duplicate ? this.budgetService.nextNumber() : source.number,
      client: source.client,
      date: this.data?.duplicate ? new Date().toISOString().substring(0, 10) : source.date,
      vatRate: source.vatRate,
    });
    source.ungroupedTasks.forEach(task => this.ungroupedTasks.push(this.buildTaskFormGroup(task)));
    source.groups.forEach(group => this.addGroup(group));
  }

  private uniqueNumber(control: AbstractControl): ValidationErrors | null {
    const value = String(control.value ?? '');
    return value && this.budgetService.isNumberTaken(value, this.editing?.id) ? { taken: true } : null;
  }

  // ---- Images ----
  onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (!input.files?.length) return;
    const files = Array.from(input.files);
    this.selectedFiles.push(...files);
    this.previewImageUrls.update(urls => [...urls, ...files.map(f => URL.createObjectURL(f))]);
    input.value = '';
  }

  removeNewImage(index: number): void {
    this.selectedFiles.splice(index, 1);
    this.previewImageUrls.update(urls => {
      URL.revokeObjectURL(urls[index]);
      return urls.filter((_, i) => i !== index);
    });
  }

  removeExistingImage(index: number): void {
    this.existingImages.update(urls => urls.filter((_, i) => i !== index));
  }

  // ---- Tasks ----
  buildTaskFormGroup(task?: Partial<BudgetTask>): TaskForm {
    return this.fb.group({
      taskId: [task?.taskId || ''],
      title: [task?.title || '', [Validators.required]],
      description: [task?.description || ''],
      price: [task?.price ?? 0, [Validators.required, Validators.min(0)]],
      unit: [(task?.unit || 'ud') as TaskUnit, [Validators.required]],
      count: [task?.count ?? 1, [Validators.required, Validators.min(0)]],
      saveToCatalog: [false],
    });
  }

  addUngroupedTask(): void {
    this.ungroupedTasks.push(this.buildTaskFormGroup());
  }

  onSelectTaskFromCatalog(taskGroup: TaskForm, selectedTaskId: string): void {
    const catalogTask = this.taskService.getById(selectedTaskId);
    if (!catalogTask) {
      taskGroup.patchValue({ taskId: '' });
      return;
    }
    taskGroup.patchValue({
      taskId: catalogTask.id,
      title: catalogTask.title,
      description: catalogTask.description,
      price: catalogTask.price,
      unit: catalogTask.unit || 'ud',
    });
  }

  removeTask(list: FormArray<TaskForm>, index: number): void {
    list.removeAt(index);
  }

  moveTask(list: FormArray<TaskForm>, index: number, delta: number): void {
    const target = index + delta;
    if (target < 0 || target >= list.length) return;
    const control = list.at(index);
    list.removeAt(index);
    list.insert(target, control);
  }

  /** Replaces the client copy stored in the budget with the current catalog data. */
  refreshClient(event: MouseEvent): void {
    event.stopPropagation();
    const current = this.form.controls.client.value;
    const fresh = this.clientService.getById(current?.id);
    if (fresh) {
      this.form.patchValue({ client: fresh });
      this.notify.info('budgets.client_refreshed');
    }
  }

  // ---- Groups ----
  addGroup(group?: BudgetGroup): void {
    const groupForm = this.fb.group({
      name: [group?.name || '', [Validators.required]],
      tasks: this.fb.array<TaskForm>([]),
    });
    group?.tasks.forEach(task => (groupForm.controls.tasks as FormArray<TaskForm>).push(this.buildTaskFormGroup(task)));
    this.groups.push(groupForm);
  }

  removeGroup(groupIndex: number): void {
    this.groups.removeAt(groupIndex);
  }

  getGroupTasks(groupIndex: number): FormArray<TaskForm> {
    return this.groups.at(groupIndex).get('tasks') as FormArray<TaskForm>;
  }

  addTaskToGroup(groupIndex: number): void {
    this.getGroupTasks(groupIndex).push(this.buildTaskFormGroup());
  }

  // ---- Save ----
  private toTask(t: Record<string, unknown>): BudgetTask {
    return {
      taskId: (t['taskId'] as string) || undefined,
      title: String(t['title'] ?? '').trim(),
      description: String(t['description'] ?? '').trim(),
      price: roundMoney(Number(t['price']) || 0),
      unit: t['unit'] as TaskUnit,
      count: Number(t['count']) || 0,
    };
  }

  private buildContent(images: string[]): BudgetContent {
    const raw = this.form.getRawValue();
    return {
      number: raw.number.trim(),
      client: raw.client!,
      date: raw.date,
      vatRate: Number(raw.vatRate),
      images,
      ungroupedTasks: raw.ungroupedTasks.map(t => this.toTask(t)),
      groups: raw.groups.map(g => ({
        name: String(g['name']).trim(),
        tasks: (g['tasks'] as Record<string, unknown>[]).map(t => this.toTask(t)),
      })),
      ...this.totals(),
    };
  }

  /** Preview of the current (unsaved) form. Local images are not included until uploaded. */
  async previewPdf(): Promise<void> {
    const company = this.companyService.activeCompany();
    if (!company || this.form.controls.client.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const target = this.generator.openPreviewWindow();
    try {
      await this.generator.generate({ budget: this.buildContent(this.existingImages()), company }, { kind: 'open', target });
    } catch (error) {
      this.notify.error('errors.pdf', error);
    }
  }

  async onSave(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.notify.error('errors.form_invalid');
      return;
    }
    const companyId = this.companyService.activeCompany()?.id;
    if (!companyId) return;

    if (this.selectedFiles.length > 0 && !this.network.online()) {
      this.notify.error('errors.images_offline');
      return;
    }

    this.isSaving.set(true);
    try {
      this.saveNewCatalogTasks();

      const budgetId = this.editing?.id ?? this.budgetService.newId();

      const removed = (this.editing?.images ?? []).filter(url => !this.existingImages().includes(url));
      if (removed.length > 0) this.storageService.trackDeletedImages(removed, companyId, budgetId);

      const uploaded =
        this.selectedFiles.length > 0
          ? await this.storageService.uploadBudgetImages(companyId, budgetId, this.selectedFiles)
          : [];

      const content = this.buildContent([...this.existingImages(), ...uploaded]);
      if (this.editing) this.budgetService.update(this.editing, content);
      else this.budgetService.create(content, budgetId);

      this.previewImageUrls().forEach(url => URL.revokeObjectURL(url));
      this.dialogRef.close(true);
    } catch (error) {
      this.notify.error('errors.save', error);
    } finally {
      this.isSaving.set(false);
    }
  }

  private saveNewCatalogTasks(): void {
    const all = [
      ...this.ungroupedTasks.controls,
      ...this.groups.controls.flatMap(g => (g.get('tasks') as FormArray<TaskForm>).controls),
    ];
    for (const control of all) {
      const val = control.getRawValue();
      if (val['saveToCatalog'] && !val['taskId']) {
        const created = this.taskService.save({
          title: String(val['title']).trim(),
          description: String(val['description'] ?? '').trim(),
          price: Number(val['price']) || 0,
          unit: val['unit'] as TaskUnit,
        });
        control.patchValue({ taskId: created.id, saveToCatalog: false });
      }
    }
  }

  onCancel(): void {
    this.dialogRef.close(null);
  }
}
