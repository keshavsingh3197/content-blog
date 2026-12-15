import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { AuthService } from '../../core/services/auth.service';
import { I18nService } from '../../core/services/i18n.service';

/**
 * Sign-in is centralized at the identity provider (admin.keshavsingh.in). This route no longer
 * renders a form — it immediately hands the browser to the IdP and returns to the console
 * afterwards. Deep links that hit a guard are redirected the same way, with their own return URL.
 */
@Component({
  selector: 'app-admin-login',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="sso-redirect">
      <i class="fas fa-shield-halved" aria-hidden="true"></i>
      <p role="status">{{ i18n.t('blog.admin.redirecting') }}</p>
    </div>
  `,
  styles: [`
    .sso-redirect {
      min-height: 60vh; display: flex; flex-direction: column; gap: 0.75rem;
      align-items: center; justify-content: center; color: var(--admin-muted, #8a8f98);
    }
    .sso-redirect i { font-size: 1.75rem; }
  `],
})
export class LoginComponent {
  private auth = inject(AuthService);
  readonly i18n = inject(I18nService);

  constructor() {
    // Return to the console root after a successful sign-in (hash route on GitHub Pages).
    this.auth.loginRedirect(`${location.origin}/#/admin`);
  }
}
