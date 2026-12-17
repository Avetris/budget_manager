import { MatDialog } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';
import { GenericDialog, GenericDialogData } from './generic/generic.dialog';

export function confirmDialog(dialog: MatDialog, data: GenericDialogData): Promise<boolean> {
  return firstValueFrom(dialog.open(GenericDialog, { data, width: '420px' }).afterClosed()).then(r => r === true);
}
