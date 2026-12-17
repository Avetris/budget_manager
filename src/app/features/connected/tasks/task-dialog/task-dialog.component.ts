import { Component, inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { TranslocoModule } from '@jsverse/transloco';

import { NotifyService } from '@core/services/notify.service';
import { TaskService } from '@core/services/task.service';
import { Task, TASK_UNITS, TaskUnit } from '@core/models/task.model';
import { MatSelectModule } from '@angular/material/select';

@Component({
    selector: 'app-task-dialog',
    standalone: true,
    imports: [
        CommonModule,
        ReactiveFormsModule,
        MatDialogModule,
        MatFormFieldModule,
        MatInputModule,
        MatButtonModule,
        MatIconModule,
        MatSelectModule,
        TranslocoModule
    ],
    templateUrl: './task-dialog.component.html',
    styleUrl: './task-dialog.component.scss'
})
export class TaskDialogComponent implements OnInit {
    private fb = inject(FormBuilder).nonNullable;
    private dialogRef = inject(MatDialogRef<TaskDialogComponent>);
    private taskService = inject(TaskService);
    private notify = inject(NotifyService);

    public data = inject<Task | null>(MAT_DIALOG_DATA, { optional: true });

    isEditing = false;
    readonly units = TASK_UNITS;
    readonly isSaving = false;

    form = this.fb.group({
        title: ['', [Validators.required]],
        description: [''],
        price: [0, [Validators.required, Validators.min(0)]],
        unit: ['ud' as TaskUnit, [Validators.required]]
    });

    ngOnInit(): void {
        if (this.data) {
            this.isEditing = true;
            this.form.patchValue({
                title: this.data.title,
                description: this.data.description,
                price: this.data.price,
                unit: this.data.unit ?? 'ud'
            });
        }
    }

    onSave(): void {
        if (this.form.invalid) {
            this.form.markAllAsTouched();
            return;
        }
        const formValue = this.form.getRawValue();
        try {
            const saved = this.taskService.save({
                id: this.data?.id,
                title: formValue.title.trim(),
                description: formValue.description.trim(),
                price: Number(formValue.price) || 0,
                unit: formValue.unit,
            });
            this.dialogRef.close(saved);
        } catch (error) {
            this.notify.error('errors.save', error);
        }
    }

    onCancel(): void {
        this.dialogRef.close(null);
    }
}