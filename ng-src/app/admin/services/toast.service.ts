import { Injectable, inject, signal } from '@angular/core';
import { I18nService } from '../../core/services/i18n.service';
import { apiErrorMessage } from '../../core/i18n/api-error';

/**
 * A toast holds a translation key, not text: the host translates it when it renders, so a toast
 * still on screen when the language changes switches with everything else.
 */
export interface Toast {
  id: number;
  kind: 'success' | 'error' | 'info';
  key: string;
  params?: Record<string, string | number>;
}

@Injectable({ providedIn: 'root' })
export class ToastService {
  private readonly i18n = inject(I18nService);

  readonly toasts = signal<Toast[]>([]);
  private nextId = 1;

  success(key: string, params?: Toast['params']) { this.push('success', key, params); }
  error(key: string, params?: Toast['params']) { this.push('error', key, params); }
  info(key: string, params?: Toast['params']) { this.push('info', key, params); }

  /**
   * Turns an HTTP error into a safe, translated message: the API's error `code` when it sent one
   * this app has text for, else `fallbackKey`. The server's English sentence is never shown.
   */
  fromError(err: unknown, fallbackKey = 'blog.errors.generic') {
    const message = apiErrorMessage(err, fallbackKey);
    const known = this.i18n.t(message.key, message.params) !== message.key;
    if (known) this.error(message.key, message.params);
    else this.error(fallbackKey);
  }

  dismiss(id: number) {
    this.toasts.update(list => list.filter(t => t.id !== id));
  }

  private push(kind: Toast['kind'], key: string, params?: Toast['params']) {
    const id = this.nextId++;
    this.toasts.update(list => [...list, { id, kind, key, params }]);
    setTimeout(() => this.dismiss(id), 4200);
  }
}
