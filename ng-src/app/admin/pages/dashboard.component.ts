import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal, ViewEncapsulation } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { forkJoin, of, catchError } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AdminApiService } from '../services/admin-api.service';
import { AuthService } from '../../core/services/auth.service';
import { ADMIN_APP_URL } from '../../core/api.config';
import { I18nService } from '../../core/services/i18n.service';

@Component({
  selector: 'app-admin-dashboard',
  standalone: true,
  styleUrl: './dashboard.scss',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, RouterModule],
  template: `
    <section class="page-head">
      <div>
        <h1 class="page-title">{{ firstName()
          ? i18n.t('blog.admin.dashboard.welcome', { name: firstName() })
          : i18n.t('blog.admin.dashboard.welcomeAnon') }} <span aria-hidden="true">👋</span></h1>
        <p class="page-sub">{{ i18n.t('blog.admin.dashboard.subtitle') }}</p>
      </div>
      <a class="btn-primary" routerLink="/admin/content/new" *ngIf="canWrite()">
        <i class="fas fa-plus" aria-hidden="true"></i> {{ i18n.t('blog.admin.content.new') }}
      </a>
    </section>

    <div class="stat-grid" role="group" [attr.aria-label]="i18n.t('blog.admin.dashboard.atAGlance')" [attr.aria-busy]="loading()">
      <div class="stat-tile a">
        <span class="stat-ico" aria-hidden="true"><i class="fas fa-file-lines"></i></span>
        <div><span class="stat-value">{{ loading() ? '…' : (contentError() ? '—' : i18n.formatNumber(contentCount())) }}</span><span class="stat-name">{{ i18n.t('blog.admin.dashboard.topics') }}</span>
          <small class="muted stat-status" *ngIf="contentError()">{{ i18n.t('blog.admin.dashboard.unavailable') }}</small></div>
      </div>
      <div class="stat-tile b">
        <span class="stat-ico" aria-hidden="true"><i class="fas fa-circle-check"></i></span>
        <div><span class="stat-value">{{ loading() ? '…' : (contentError() ? '—' : i18n.formatNumber(publishedCount())) }}</span><span class="stat-name">{{ i18n.t('blog.admin.status.published') }}</span>
          <small class="muted stat-status" *ngIf="contentError()">{{ i18n.t('blog.admin.dashboard.unavailable') }}</small></div>
      </div>
      <div class="stat-tile c">
        <span class="stat-ico" aria-hidden="true"><i class="fas fa-images"></i></span>
        <div><span class="stat-value">{{ loading() ? '…' : (mediaError() ? '—' : i18n.formatNumber(mediaCount())) }}</span><span class="stat-name">{{ i18n.t('blog.admin.dashboard.mediaFiles') }}</span>
          <small class="muted stat-status" *ngIf="mediaError()">{{ i18n.t('blog.admin.dashboard.unavailable') }}</small></div>
      </div>
      <!--
        No "Users" tile. It used to render the row count of this app's own users collection, which
        no authentication path reads any more — a number that looked authoritative and was not.
        Accounts live at the identity provider; the quick action below links straight to them.
      -->
      <div class="stat-tile" [class.ok]="twoFa()" [class.warn]="!twoFa()">
        <span class="stat-ico" aria-hidden="true"><i class="fas" [class.fa-lock]="twoFa()" [class.fa-lock-open]="!twoFa()"></i></span>
        <div>
          <span class="stat-value">{{ i18n.t(twoFa() ? 'blog.admin.dashboard.on' : 'blog.admin.dashboard.off') }}</span>
          <span class="stat-name">{{ i18n.t('blog.admin.dashboard.twoFa') }}</span>
        </div>
        <a *ngIf="!twoFa()" class="stat-cta" [href]="idpUrl + '/security'" target="_blank" rel="noopener"
           [attr.aria-label]="i18n.t('blog.admin.dashboard.enableTwoFaAria')">{{ i18n.t('blog.admin.dashboard.enable') }}</a>
      </div>
    </div>

    <!-- Architecture at a glance -->
    <div class="panel diagram-panel">
      <h2 class="panel-head"><i class="fas fa-diagram-project" aria-hidden="true"></i> {{ i18n.t('blog.admin.arch.title') }}</h2>
      <div class="arch">
        <div class="arch-node ui">
          <i class="fas fa-window-maximize" aria-hidden="true"></i>
          <strong>{{ i18n.t('blog.admin.arch.console') }}</strong>
          <small>{{ i18n.t('blog.admin.arch.consoleSub') }}</small>
        </div>
        <div class="arch-flow">
          <span class="arch-label">HTTPS · JWT</span>
          <div class="arch-line"><span class="arch-pulse"></span></div>
        </div>
        <div class="arch-node gate">
          <i class="fas fa-shield-halved" aria-hidden="true"></i>
          <strong>{{ i18n.t('blog.admin.arch.idp') }}</strong>
          <small>{{ i18n.t('blog.admin.arch.idpSub') }}</small>
        </div>
        <div class="arch-flow">
          <span class="arch-label">{{ i18n.t('blog.admin.arch.validated') }}</span>
          <div class="arch-line"><span class="arch-pulse"></span></div>
        </div>
        <div class="arch-node api">
          <i class="fas fa-server" aria-hidden="true"></i>
          <strong>.NET Web API</strong>
          <small>{{ i18n.t('blog.admin.arch.apiSub') }}</small>
        </div>
        <div class="arch-flow">
          <span class="arch-label">{{ i18n.t('blog.admin.arch.driver') }}</span>
          <div class="arch-line"><span class="arch-pulse"></span></div>
        </div>
        <div class="arch-node db">
          <i class="fas fa-database" aria-hidden="true"></i>
          <strong>MongoDB</strong>
          <small>{{ i18n.t('blog.admin.arch.dbSub') }}</small>
        </div>
      </div>
    </div>

    <!-- Quick actions -->
    <div class="panel">
      <h2 class="panel-head"><i class="fas fa-bolt" aria-hidden="true"></i> {{ i18n.t('blog.admin.quick.title') }}</h2>
      <div class="quick-grid">
        <a class="quick-card" routerLink="/admin/content">
          <span class="quick-ico q1" aria-hidden="true"><i class="fas fa-file-lines"></i></span>
          <strong>{{ i18n.t('blog.admin.quick.content') }}</strong><small>{{ i18n.t('blog.admin.quick.contentSub') }}</small>
        </a>
        <a class="quick-card" routerLink="/admin/media">
          <span class="quick-ico q2" aria-hidden="true"><i class="fas fa-cloud-arrow-up"></i></span>
          <strong>{{ i18n.t('blog.admin.quick.media') }}</strong><small>{{ i18n.t('blog.admin.quick.mediaSub') }}</small>
        </a>
        <a class="quick-card" [href]="idpUrl + '/users'" target="_blank" rel="noopener" *ngIf="isAdmin()">
          <span class="quick-ico q3" aria-hidden="true"><i class="fas fa-user-plus"></i></span>
          <strong>{{ i18n.t('blog.admin.quick.users') }}</strong><small>{{ i18n.t('blog.admin.quick.usersSub') }}</small>
        </a>
        <a class="quick-card" [href]="idpUrl + '/security'" target="_blank" rel="noopener">
          <span class="quick-ico q4" aria-hidden="true"><i class="fas fa-key"></i></span>
          <strong>{{ i18n.t('blog.admin.quick.security') }}</strong><small>{{ i18n.t('blog.admin.quick.securitySub') }}</small>
        </a>
      </div>
    </div>
  `,
})
export class DashboardComponent implements OnInit {
  private api = inject(AdminApiService);
  private auth = inject(AuthService);
  readonly i18n = inject(I18nService);
  private readonly destroyRef = inject(DestroyRef);

  contentCount = signal(0);
  publishedCount = signal(0);
  mediaCount = signal(0);
  loading = signal(true);

  /** A source that failed to load reads as unavailable rather than a plausible 0. */
  readonly contentError = signal(false);
  readonly mediaError = signal(false);

  /**
   * Central identity provider — users, roles, security/2FA and settings are managed there.
   * Injected, so a local console does not link a developer to production.
   */
  readonly idpUrl = inject(ADMIN_APP_URL);

  firstName = computed(() => (this.auth.user()?.displayName ?? '').split(' ')[0]);
  isAdmin = computed(() => this.auth.hasRole('Admin'));
  canWrite = computed(() => this.auth.hasRole('Admin', 'Editor'));
  twoFa = computed(() => !!this.auth.user()?.twoFactorEnabled);

  ngOnInit(): void {
    forkJoin({
      content: this.api.listContent().pipe(catchError(() => {
        this.contentError.set(true);
        return of([]);
      })),
      media: this.api.listMedia().pipe(catchError(() => {
        this.mediaError.set(true);
        return of([]);
      })),
    }).pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ content, media }) => {
          this.contentCount.set(content.length);
          this.publishedCount.set(content.filter(c => c.published).length);
          this.mediaCount.set(media.length);
          this.loading.set(false);
        },
        error: () => {
          this.loading.set(false);
        },
      });
  }
}
