import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { animate, style, transition, trigger } from '@angular/animations';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AdminApiService } from '../services/admin-api.service';
import { AuthService } from '../../core/services/auth.service';
import { ToastService } from '../services/toast.service';
import { LoadingStateComponent } from '../../shared/components/loading-state/loading-state.component';
import { BrandDataTableComponent, BrandTableColumn } from '@keshavsingh3197/web-ui';
import { ContentListItem } from '../admin.models';
import { I18nService } from '../../core/services/i18n.service';

@Component({
  selector: 'app-admin-content-list',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, RouterModule, BrandDataTableComponent, LoadingStateComponent],
  template: `
    <section class="page-head">
      <div><h1 class="page-title">{{ i18n.t('blog.admin.content.title') }}</h1>
        <p class="page-sub">{{ i18n.t('blog.admin.content.subtitle') }}</p></div>
      <a class="btn-primary" routerLink="/admin/content/new" *ngIf="canWrite()">
        <i class="fas fa-plus" aria-hidden="true"></i> {{ i18n.t('blog.admin.content.new') }}
      </a>
    </section>

    <div class="panel">
      <app-loading-state *ngIf="loading()" variant="rows" [count]="5" />
      <brand-data-table
        *ngIf="!loading()"
        [columns]="columns()"
        [rows]="items()"
        [trackBy]="trackRow"
        [searchPlaceholder]="i18n.t('blog.admin.content.search')"
        defaultSortKey="updatedAt"
        defaultSortDir="desc"
      >
        <ng-template let-c>
          <tr @rowIn>
            <td><strong>{{ c.title }}</strong><small class="muted d-block">/{{ c.slug }}</small></td>
            <td><span class="pill folder"><i class="fas fa-folder" aria-hidden="true"></i> {{ c.folder || '—' }}</span></td>
            <td><span class="tag" *ngFor="let t of c.tags">#{{ t }}</span></td>
            <td>
              <span class="badge" [class.on]="c.published" [class.off]="!c.published">
                {{ i18n.t(c.published ? 'blog.admin.status.published' : 'blog.admin.status.draft') }}
              </span>
            </td>
            <td class="muted">{{ i18n.formatDate(c.updatedAt) }}</td>
            <td class="row-actions">
              <a class="icon-btn" [routerLink]="['/admin/content', c.id]" [title]="i18n.t('common.actions.edit')" *ngIf="canWrite()"
                 [attr.aria-label]="i18n.t('blog.admin.editItem', { name: c.title })">
                <i class="fas fa-pen" aria-hidden="true"></i></a>
              <button type="button" class="icon-btn danger" (click)="remove(c)" [title]="i18n.t('common.actions.delete')" *ngIf="canWrite()"
                      [attr.aria-label]="i18n.t('blog.admin.deleteItem', { name: c.title })">
                <i class="fas fa-trash" aria-hidden="true"></i></button>
            </td>
          </tr>
        </ng-template>
        <div table-empty><i class="fas fa-file-circle-plus" aria-hidden="true"></i> {{ i18n.t('blog.admin.content.empty') }}</div>
      </brand-data-table>
    </div>
  `,
  animations: [trigger('rowIn', [transition(':enter', [
    style({ opacity: 0, transform: 'translateY(6px)' }),
    animate('220ms ease-out', style({ opacity: 1, transform: 'none' })),
  ])])],
})
export class ContentListComponent implements OnInit {
  private api = inject(AdminApiService);
  private auth = inject(AuthService);
  private toast = inject(ToastService);
  readonly i18n = inject(I18nService);
  private readonly destroyRef = inject(DestroyRef);

  items = signal<ContentListItem[]>([]);
  loading = signal(true);

  canWrite = computed(() => this.auth.hasRole('Admin', 'Editor'));

  /**
   * `value` drives search, sort and the filter dropdowns, so each one returns the text the cell
   * shows. Tags opt out of sorting — ordering a list by a joined tag string is meaningless — but
   * keep a `value` so a tag still matches the search box. A computed, so the headings and the
   * status text follow a language switch.
   */
  readonly columns = computed<BrandTableColumn<ContentListItem>[]>(() => {
    const t = (key: string) => this.i18n.t(key);
    const published = t('blog.admin.status.published');
    const draft = t('blog.admin.status.draft');
    return [
      { key: 'title', label: t('blog.admin.col.title'), value: c => c.title },
      { key: 'folder', label: t('blog.admin.col.folder'), value: c => c.folder, filterable: true },
      { key: 'tags', label: t('blog.admin.col.tags'), value: c => c.tags.join(' '), sortable: false },
      { key: 'published', label: t('blog.admin.col.status'), value: c => (c.published ? published : draft), filterable: true },
      { key: 'updatedAt', label: t('blog.admin.col.updated'), value: c => c.updatedAt },
      { key: 'actions', label: '' },
    ];
  });

  ngOnInit(): void { this.load(); }

  load(): void {
    this.loading.set(true);
    // The list is fetched whole and filtered in the browser by brand-data-table. The API still
    // accepts a `q`, but running both would put two search boxes on one screen.
    this.api.listContent()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: c => { this.items.set(c); this.loading.set(false); },
        error: e => { this.loading.set(false); this.toast.fromError(e); },
      });
  }

  remove(c: ContentListItem): void {
    if (!confirm(this.i18n.t('blog.admin.confirmDelete', { name: c.title }))) return;
    this.api.deleteContent(c.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => { this.toast.success('blog.admin.content.deleted'); this.load(); },
        error: e => this.toast.fromError(e),
      });
  }

  trackRow = (c: ContentListItem) => c.id;
}
