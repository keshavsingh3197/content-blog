import { ChangeDetectionStrategy, Component, HostListener, ViewEncapsulation, computed, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule, Router } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { ThemeService } from '../../core/services/theme.service';
import { ToastService } from '../services/toast.service';
import { ToastHostComponent } from '../components/toast-host.component';
import { ADMIN_APP_URL } from '../../core/api.config';
import { I18nService } from '../../core/services/i18n.service';

interface NavLink {
  /** Translation key. */
  label: string;
  icon: string;
  path: string;
  exact: boolean;
  roles?: ('Admin' | 'Editor' | 'Viewer')[];
}

@Component({
  selector: 'app-admin-layout',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  // The admin stylesheet rides this component so it is bundled into the lazy /admin
  // chunk instead of the public global bundle. Encapsulation is None because the rules
  // target the whole console (child routes, dialogs, toasts), not just this template.
  styleUrl: '../admin.scss',
  encapsulation: ViewEncapsulation.None,
  imports: [CommonModule, FormsModule, RouterModule, ToastHostComponent],
  template: `
    <div class="admin-shell">
      <aside id="admin-sidebar" class="admin-sidebar" [class.open]="menuOpen">
        <div class="admin-brand">
          <span class="admin-brand-mark" aria-hidden="true"><i class="fas fa-shield-halved"></i></span>
          <span class="admin-brand-text">{{ i18n.t('blog.admin.brand.title') }}<span>{{ i18n.t('blog.admin.brand.subtitle') }}</span></span>
        </div>

        <nav class="admin-nav" [attr.aria-label]="i18n.t('blog.admin.nav.sections')">
          <ng-container *ngFor="let link of visibleLinks()">
            <a class="admin-nav-link"
               [routerLink]="link.path"
               [routerLinkActive]="'active'"
               [routerLinkActiveOptions]="{ exact: link.exact }"
               ariaCurrentWhenActive="page"
               (click)="menuOpen = false">
              <i class="fas" [ngClass]="link.icon" aria-hidden="true"></i>
              <span>{{ i18n.t(link.label) }}</span>
              <span class="admin-nav-dot" aria-hidden="true"></span>
            </a>
          </ng-container>
        </nav>

        <a class="admin-nav-link" [href]="idpUrl" target="_blank" rel="noopener">
          <i class="fas fa-user-shield" aria-hidden="true"></i>
          <span>{{ i18n.t('blog.admin.nav.identity') }}</span>
          <span class="visually-hidden">{{ i18n.t('blog.admin.opensInNewTab') }}</span>
          <i class="fas fa-arrow-up-right-from-square admin-nav-external" aria-hidden="true"></i>
        </a>

        <div class="admin-sidebar-foot">
          <div class="admin-user-chip">
            <span class="admin-avatar" aria-hidden="true">{{ initials() }}</span>
            <span class="admin-user-meta">
              <strong>{{ user()?.displayName }}</strong>
              <small>{{ i18n.t('blog.admin.role.' + topRole()) }}</small>
            </span>
          </div>
          <button type="button" class="admin-logout" (click)="logout()">
            <i class="fas fa-arrow-right-from-bracket" aria-hidden="true"></i> {{ i18n.t('blog.admin.signOut') }}
          </button>
        </div>
      </aside>

      <div class="admin-main">
        <header class="admin-topbar">
          <button type="button" class="admin-burger" (click)="menuOpen = !menuOpen"
                  [attr.aria-label]="i18n.t('blog.nav.toggleMenu')" aria-controls="admin-sidebar" [attr.aria-expanded]="menuOpen">
            <i class="fas" [class.fa-bars]="!menuOpen" [class.fa-xmark]="menuOpen" aria-hidden="true"></i>
          </button>
          <div class="admin-topbar-spacer"></div>
          <!-- The same picker as the public navbar: one choice, shared through the ks_lang cookie. -->
          <label class="admin-lang-picker" *ngIf="i18n.showPicker()">
            <span class="visually-hidden">{{ i18n.t('common.label.language') }}</span>
            <select [ngModel]="i18n.locale()" (ngModelChange)="i18n.use($event)"
                    [title]="i18n.t('common.label.language')">
              <option *ngFor="let l of i18n.locales()" [value]="l.code" [attr.lang]="l.code">{{ l.nativeName }}</option>
            </select>
          </label>
          <a class="admin-topbar-btn" routerLink="/" [title]="i18n.t('blog.admin.viewSite')" [attr.aria-label]="i18n.t('blog.admin.viewSite')">
            <i class="fas fa-arrow-up-right-from-square" aria-hidden="true"></i>
          </a>
          <button type="button" class="admin-topbar-btn" (click)="theme.toggle()"
                  [attr.aria-label]="i18n.t(theme.theme() === 'dark' ? 'blog.admin.theme.toLight' : 'blog.admin.theme.toDark')"
                  [title]="i18n.t(theme.theme() === 'dark' ? 'blog.admin.theme.toLight' : 'blog.admin.theme.toDark')">
            <i class="fas" [class.fa-sun]="theme.theme() === 'dark'" [class.fa-moon]="theme.theme() === 'light'" aria-hidden="true"></i>
          </button>
          <div class="admin-topbar-user" [title]="user()?.displayName ?? ''">
            <span class="admin-avatar sm" aria-hidden="true">{{ initials() }}</span>
          </div>
        </header>

        <main class="admin-content">
          <router-outlet></router-outlet>
        </main>
      </div>

      <div class="admin-backdrop" [class.show]="menuOpen" (click)="menuOpen = false" aria-hidden="true"></div>
    </div>

    <app-toast-host></app-toast-host>
  `,
})
export class AdminLayoutComponent {
  private auth = inject(AuthService);
  private router = inject(Router);
  private toast = inject(ToastService);
  theme = inject(ThemeService);
  readonly i18n = inject(I18nService);

  menuOpen = false;
  user = this.auth.user;

  // Users & roles, security/2FA and settings live at the central identity provider
  // (admin.keshavsingh.in) — see the "Identity & account" link in the sidebar foot.
  private links: NavLink[] = [
    { label: 'blog.admin.nav.dashboard', icon: 'fa-gauge-high', path: '/admin', exact: true },
    { label: 'blog.admin.nav.content', icon: 'fa-file-lines', path: '/admin/content', exact: false },
    { label: 'blog.admin.nav.media', icon: 'fa-images', path: '/admin/media', exact: false },
    { label: 'blog.admin.nav.links', icon: 'fa-link', path: '/admin/links', exact: false },
    { label: 'blog.admin.nav.comments', icon: 'fa-comments', path: '/admin/comments', exact: false, roles: ['Admin'] },
  ];

  /**
   * The central identity provider where account, 2FA, users and settings are managed. Injected
   * rather than hardcoded so a local console links to a local IdP — `window.__ADMIN_APP_URL__`
   * carries the deployed value.
   */
  readonly idpUrl = inject(ADMIN_APP_URL);

  visibleLinks = computed(() => {
    const u = this.user();
    return this.links.filter(l => !l.roles || (u && l.roles.some(r => u.roles.includes(r))));
  });

  initials = computed(() => {
    const name = this.user()?.displayName ?? '?';
    return name.split(/\s+/).map(p => p[0]).slice(0, 2).join('').toUpperCase();
  });

  // Roles arrive in insertion order, so ['Editor','Admin'] would otherwise label an admin
  // "Editor". Show the most privileged one the user actually holds.
  private static readonly RolePrecedence = ['Admin', 'Editor', 'Viewer'] as const;

  topRole = computed(() => {
    const roles = this.user()?.roles ?? [];
    return AdminLayoutComponent.RolePrecedence.find(r => roles.includes(r)) ?? 'Viewer';
  });

  /** Escape dismisses the off-canvas sidebar on narrow screens, as the backdrop click does. */
  @HostListener('document:keydown.escape')
  closeMenu(): void {
    if (this.menuOpen) this.menuOpen = false;
  }

  logout(): void {
    this.auth.logout().subscribe({
      next: () => this.done(),
      error: () => this.done(),
    });
  }

  private done(): void {
    this.toast.info('blog.admin.toast.signedOut');
    // Not /admin/login: that component immediately redirects to the identity provider, so there
    // would be no signed-out resting state — you could not log out and stay on the site.
    this.router.navigate(['/']);
  }
}
