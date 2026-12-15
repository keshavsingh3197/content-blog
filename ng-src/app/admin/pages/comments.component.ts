import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { animate, style, transition, trigger } from '@angular/animations';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommentBan, CommentsService, ModeratedComment } from '../../core/services/comments.service';
import { AuthService } from '../../core/services/auth.service';
import { ToastService } from '../services/toast.service';
import { LoadingStateComponent } from '../../shared/components/loading-state/loading-state.component';
import { BrandDataTableComponent, BrandTableColumn } from '@keshavsingh3197/web-ui';
import { I18nService } from '../../core/services/i18n.service';

/**
 * Comment moderation.
 *
 * Comments are published the moment an approved reader posts them, so this screen is the correction
 * mechanism rather than a gate: hide something that should not be on the page, delete it outright,
 * or stop an account from posting again. Hiding is preferred to deleting — a hidden comment is off
 * the page but still on the record.
 */
@Component({
  selector: 'app-admin-comments',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, BrandDataTableComponent, LoadingStateComponent],
  animations: [
    trigger('rowIn', [
      transition(':enter', [
        style({ opacity: 0, transform: 'translateY(-4px)' }),
        animate('160ms ease-out', style({ opacity: 1, transform: 'none' })),
      ]),
    ]),
  ],
  template: `
    <section class="page-head">
      <div>
        <h1 class="page-title">{{ i18n.t('blog.admin.nav.comments') }}</h1>
        <p class="page-sub">{{ i18n.t('blog.admin.comments.subtitle') }}</p>
      </div>
      <button type="button" class="btn-primary" (click)="reload()" [disabled]="loading()" [attr.aria-busy]="loading()">
        <i class="fas fa-rotate" [class.fa-spin]="loading()" aria-hidden="true"></i> {{ i18n.t('blog.admin.comments.refresh') }}
      </button>
    </section>

    <div class="panel">
      <app-loading-state *ngIf="loading()" variant="rows" [count]="5" />

      <brand-data-table
        *ngIf="!loading()"
        [columns]="columns()"
        [rows]="comments()"
        [trackBy]="trackRow"
        [searchPlaceholder]="i18n.t('blog.admin.comments.search')"
        defaultSortKey="createdAt"
        defaultSortDir="desc"
      >
        <ng-template let-c>
          <tr @rowIn>
            <td>
              <div class="cell-user">
                <span>
                  <strong>{{ c.displayName }}</strong>
                  <!-- Plain-text binding, exactly as the public page renders it. -->
                  <small class="comment-preview">{{ c.body || i18n.t('blog.admin.comments.deletedBody') }}</small>
                </span>
              </div>
            </td>
            <td><small class="muted">{{ c.path }}</small></td>
            <td class="muted">{{ i18n.formatDate(c.createdAt, dateTime) }}</td>
            <td>
              <span class="badge off" *ngIf="c.isDeleted">{{ i18n.t('blog.admin.comments.state.deleted') }}</span>
              <span class="badge off" *ngIf="c.isHidden && !c.isDeleted"
                    [title]="c.hiddenReason || ''">{{ i18n.t('blog.admin.comments.state.hidden') }}</span>
              <span class="badge on" *ngIf="!c.isHidden && !c.isDeleted">{{ i18n.t('blog.admin.comments.state.visible') }}</span>
            </td>
            <td class="row-actions">
              <ng-container *ngIf="!c.isDeleted">
                <button type="button" class="icon-btn" *ngIf="!c.isHidden" [title]="i18n.t('blog.admin.comments.hide')"
                        [attr.aria-label]="i18n.t('blog.admin.comments.hide')"
                        (click)="hide(c)"><i class="fas fa-eye-slash" aria-hidden="true"></i></button>
                <button type="button" class="icon-btn" *ngIf="c.isHidden" [title]="i18n.t('blog.admin.comments.unhide')"
                        [attr.aria-label]="i18n.t('blog.admin.comments.unhide')"
                        (click)="unhide(c)"><i class="fas fa-eye" aria-hidden="true"></i></button>
                <button type="button" class="icon-btn danger" [title]="i18n.t('blog.admin.comments.deletePermanently')"
                        [attr.aria-label]="i18n.t('blog.admin.comments.deletePermanently')"
                        (click)="remove(c)"><i class="fas fa-trash" aria-hidden="true"></i></button>
              </ng-container>
              <button type="button" class="icon-btn danger" [title]="i18n.t('blog.admin.comments.ban')"
                      [attr.aria-label]="i18n.t('blog.admin.comments.banAria', { name: c.displayName })"
                      (click)="ban(c)" *ngIf="!isBanned(c.userId)">
                <i class="fas fa-user-slash" aria-hidden="true"></i>
              </button>
              <button type="button" class="icon-btn" [title]="i18n.t('blog.admin.comments.unban')"
                      [attr.aria-label]="i18n.t('blog.admin.comments.unbanAria', { name: c.displayName })"
                      (click)="unban(c.userId)" *ngIf="isBanned(c.userId)">
                <i class="fas fa-user-check" aria-hidden="true"></i>
              </button>
            </td>
          </tr>
        </ng-template>
        <div table-empty>{{ i18n.t('blog.admin.comments.empty') }}</div>
      </brand-data-table>
    </div>

    <div class="panel" *ngIf="bans().length">
      <h2 class="panel-heading">{{ i18n.t('blog.admin.comments.blockedTitle') }}</h2>
      <brand-data-table
        [columns]="banColumns()"
        [rows]="bans()"
        [trackBy]="trackBanRow"
        [paginate]="false"
        [searchPlaceholder]="i18n.t('blog.admin.comments.searchBlocked')"
        defaultSortKey="createdAt"
        defaultSortDir="desc"
      >
        <ng-template let-b>
          <tr>
            <td><strong>{{ b.displayName }}</strong></td>
            <td class="muted">{{ b.reason || '—' }}</td>
            <td class="muted">{{ i18n.formatDate(b.createdAt) }}</td>
            <td class="row-actions">
              <button type="button" class="icon-btn" [title]="i18n.t('blog.admin.comments.unblock')" (click)="unban(b.userId)"
                      [attr.aria-label]="i18n.t('blog.admin.comments.unblockAria', { name: b.displayName })">
                <i class="fas fa-user-check" aria-hidden="true"></i>
              </button>
            </td>
          </tr>
        </ng-template>
        <div table-empty>{{ i18n.t('blog.admin.comments.noneBlocked') }}</div>
      </brand-data-table>
    </div>
  `
})
export class AdminCommentsComponent implements OnInit {
  readonly loading = signal(false);
  readonly comments = signal<ModeratedComment[]>([]);
  readonly bans = signal<CommentBan[]>([]);

  /**
   * `value` feeds search, sort and the filter dropdowns, so each returns the text its cell shows.
   * Document and State are `filterable`, which replaces the old path box and the "show hidden &
   * deleted" checkbox with dropdowns of the values actually present. Computed, so the headings and
   * state text follow a language switch.
   */
  readonly columns = computed<BrandTableColumn<ModeratedComment>[]>(() => {
    const t = (key: string) => this.i18n.t(key);
    return [
      { key: 'comment', label: t('blog.admin.col.comment'), value: c => `${c.displayName} ${c.body ?? ''}` },
      { key: 'path', label: t('blog.admin.col.document'), value: c => c.path, filterable: true },
      { key: 'createdAt', label: t('blog.admin.col.posted'), value: c => c.createdAt },
      { key: 'state', label: t('blog.admin.col.state'), value: c => this.state(c), filterable: true },
      { key: 'actions', label: '' },
    ];
  });

  readonly banColumns = computed<BrandTableColumn<CommentBan>[]>(() => {
    const t = (key: string) => this.i18n.t(key);
    return [
      { key: 'displayName', label: t('blog.admin.col.reader'), value: b => b.displayName },
      { key: 'reason', label: t('blog.admin.col.reason'), value: b => b.reason ?? '' },
      { key: 'createdAt', label: t('blog.admin.col.since'), value: b => b.createdAt },
      { key: 'actions', label: '' },
    ];
  });

  /** Date and time for the "Posted" column, in the active language. */
  readonly dateTime: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit' };

  private state(c: ModeratedComment): string {
    if (c.isDeleted) return this.i18n.t('blog.admin.comments.state.deleted');
    return this.i18n.t(c.isHidden ? 'blog.admin.comments.state.hidden' : 'blog.admin.comments.state.visible');
  }

  readonly i18n = inject(I18nService);
  private readonly api = inject(CommentsService);
  private readonly toast = inject(ToastService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);

  ngOnInit(): void {
    this.reload();
    this.loadBans();
  }

  reload(): void {
    this.loading.set(true);
    // Fetched whole and filtered in the browser by brand-data-table. The API still accepts a
    // path, but running both would put two filters for the same thing on one screen.
    this.api.moderationList()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: rows => {
          this.comments.set(rows);
          this.loading.set(false);
        },
        error: (e) => {
          this.toast.fromError(e, 'blog.admin.comments.loadFailed');
          this.loading.set(false);
        },
      });
  }

  isBanned(userId: string): boolean {
    return this.bans().some(b => b.userId === userId);
  }

  hide(c: ModeratedComment): void {
    const reason = prompt(this.i18n.t('blog.admin.comments.hideReason')) ?? undefined;
    this.api.hide(c.id, reason)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.patch(c.id, { isHidden: true, hiddenReason: reason ?? null });
          this.toast.success('blog.admin.comments.hidden');
        },
        error: (e) => this.toast.fromError(e, 'blog.admin.comments.hideFailed'),
      });
  }

  unhide(c: ModeratedComment): void {
    this.api.unhide(c.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.patch(c.id, { isHidden: false, hiddenReason: null });
          this.toast.success('blog.admin.comments.restored');
        },
        error: (e) => this.toast.fromError(e, 'blog.admin.comments.restoreFailed'),
      });
  }

  remove(c: ModeratedComment): void {
    if (!confirm(this.i18n.t('blog.admin.comments.confirmDelete', { name: c.displayName }))) return;

    this.api.remove(c.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.patch(c.id, { isDeleted: true, body: '' });
          this.toast.success('blog.admin.comments.deleted');
        },
        error: (e) => this.toast.fromError(e, 'blog.admin.comments.deleteFailed'),
      });
  }

  ban(c: ModeratedComment): void {
    if (c.userId === this.auth.user()?.id) {
      this.toast.error('blog.admin.comments.cannotBlockSelf');
      return;
    }
    if (!confirm(this.i18n.t('blog.admin.comments.confirmBan', { name: c.displayName }))) return;

    const reason = prompt(this.i18n.t('blog.admin.comments.banReason')) ?? undefined;
    this.api.ban(c.userId, reason)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ban => {
          this.bans.set([ban, ...this.bans().filter(b => b.userId !== ban.userId)]);
          this.toast.success('blog.admin.comments.banned', { name: ban.displayName });
        },
        error: (e) => this.toast.fromError(e, 'blog.admin.comments.banFailed'),
      });
  }

  unban(userId: string): void {
    this.api.unban(userId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.bans.set(this.bans().filter(b => b.userId !== userId));
          this.toast.success('blog.admin.comments.unbanned');
        },
        error: (e) => this.toast.fromError(e, 'blog.admin.comments.unbanFailed'),
      });
  }

  trackRow = (c: ModeratedComment) => c.id;
  trackBanRow = (b: CommentBan) => b.userId;

  private loadBans(): void {
    this.api.bans()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: rows => this.bans.set(rows),
        error: (e) => this.toast.fromError(e, 'blog.admin.comments.bansLoadFailed'),
      });
  }

  private patch(id: string, changes: Partial<ModeratedComment>): void {
    this.comments.set(this.comments().map(c => (c.id === id ? { ...c, ...changes } : c)));
  }
}
