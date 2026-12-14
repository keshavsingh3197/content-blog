import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { I18nService } from '../../../core/services/i18n.service';

/**
 * The one way a reader-facing page says "that did not load" — and, unlike the old inline alerts,
 * offers a way out that does not involve reloading the whole site.
 *
 * `role="alert"` so the failure is announced when it replaces a skeleton; the retry button is the
 * page's only action, so it is what keyboard users land on next.
 */
@Component({
  selector: 'app-load-error',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="empty-state load-error" role="alert">
      <i class="fas fa-triangle-exclamation empty-state-icon load-error-icon" aria-hidden="true"></i>
      <p class="empty-state-text">{{ message() }}</p>
      <div class="empty-state-actions">
        <button type="button" class="btn-solid" (click)="retry.emit()">
          <i class="fas fa-rotate-right" aria-hidden="true"></i>{{ i18n.t('common.actions.retry') }}
        </button>
      </div>
    </div>
  `,
})
export class LoadErrorComponent {
  protected readonly i18n = inject(I18nService);

  readonly message = input.required<string>();
  readonly retry = output<void>();
}
