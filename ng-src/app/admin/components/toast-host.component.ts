import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ToastService } from '../services/toast.service';
import { I18nService } from '../../core/services/i18n.service';

@Component({
  selector: 'app-toast-host',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule],
  template: `
    <div class="admin-toast-host" aria-live="polite">
      <div *ngFor="let t of toast.toasts()" class="admin-toast" [ngClass]="t.kind"
           [attr.role]="t.kind === 'error' ? 'alert' : 'status'">
        <i class="fas"
           [class.fa-circle-check]="t.kind === 'success'"
           [class.fa-circle-exclamation]="t.kind === 'error'"
           [class.fa-circle-info]="t.kind === 'info'" aria-hidden="true"></i>
        <span>{{ i18n.t(t.key, t.params) }}</span>
        <button type="button" (click)="toast.dismiss(t.id)" [attr.aria-label]="i18n.t('blog.admin.toast.dismiss')"><i class="fas fa-xmark" aria-hidden="true"></i></button>
      </div>
    </div>
  `,
})
export class ToastHostComponent {
  toast = inject(ToastService);
  readonly i18n = inject(I18nService);
}
