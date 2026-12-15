import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, HostListener, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { animate, style, transition, trigger } from '@angular/animations';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AdminApiService } from '../services/admin-api.service';
import { AuthService } from '../../core/services/auth.service';
import { ToastService } from '../services/toast.service';
import { LoadingStateComponent } from '../../shared/components/loading-state/loading-state.component';
import { BrandDataTableComponent, BrandTableColumn } from '@keshavsingh3197/web-ui';
import { Link } from '../admin.models';
import { I18nService } from '../../core/services/i18n.service';

interface LinkModel {
  id?: string;
  title: string;
  url: string;
  category: string;
  description: string;
  icon: string;
  order: number;
  visible: boolean;
}

@Component({
  selector: 'app-admin-links',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, FormsModule, BrandDataTableComponent, LoadingStateComponent],
  template: `
    <section class="page-head">
      <div><h1 class="page-title">{{ i18n.t('blog.admin.nav.links') }}</h1>
        <p class="page-sub">{{ i18n.t('blog.admin.links.subtitle') }}</p></div>
      <button type="button" class="btn-primary" (click)="openCreate()" *ngIf="canWrite()">
        <i class="fas fa-plus" aria-hidden="true"></i> {{ i18n.t('blog.admin.links.add') }}
      </button>
    </section>

    <div class="panel">
      <app-loading-state *ngIf="loading()" variant="rows" [count]="5" />
      <brand-data-table
        *ngIf="!loading()"
        [columns]="columns()"
        [rows]="links()"
        [trackBy]="trackRow"
        [searchPlaceholder]="i18n.t('blog.admin.links.search')"
        defaultSortKey="order"
      >
        <ng-template let-l>
          <tr @rowIn>
            <td>
              <div class="cell-user">
                <span class="link-ico" aria-hidden="true"><i class="fas" [ngClass]="l.icon || 'fa-link'"></i></span>
                <span>
                  <strong>{{ l.title }}</strong>
                  <small><a [href]="l.url" target="_blank" rel="noopener" class="muted">{{ l.url }}<span class="visually-hidden"> {{ i18n.t('blog.admin.opensInNewTab') }}</span></a></small>
                </span>
              </div>
            </td>
            <td><span class="pill folder" *ngIf="l.category">{{ l.category }}</span>
              <span class="muted" *ngIf="!l.category">—</span></td>
            <td class="muted">{{ l.order }}</td>
            <td>
              <span class="badge" [class.on]="l.visible" [class.off]="!l.visible">
                {{ i18n.t(l.visible ? 'blog.admin.links.visible' : 'blog.admin.links.hidden') }}
              </span>
            </td>
            <td class="row-actions" *ngIf="canWrite()">
              <button type="button" class="icon-btn" (click)="openEdit(l)" [title]="i18n.t('common.actions.edit')"
                      [attr.aria-label]="i18n.t('blog.admin.editItem', { name: l.title })"><i class="fas fa-pen" aria-hidden="true"></i></button>
              <button type="button" class="icon-btn danger" (click)="remove(l)" [title]="i18n.t('common.actions.delete')"
                      [attr.aria-label]="i18n.t('blog.admin.deleteItem', { name: l.title })"><i class="fas fa-trash" aria-hidden="true"></i></button>
            </td>
            <td *ngIf="!canWrite()"></td>
          </tr>
        </ng-template>
        <div table-empty><i class="fas fa-link-slash" aria-hidden="true"></i> {{ i18n.t('blog.admin.links.empty') }}</div>
      </brand-data-table>
    </div>

    <div class="admin-dialog-scrim" *ngIf="editing()" (click)="close()">
      <div class="admin-dialog" role="dialog" aria-modal="true" aria-labelledby="link-dialog-title"
           (click)="$event.stopPropagation()" @modalIn>
        <div class="admin-dialog-head">
          <h3 id="link-dialog-title">{{ i18n.t(model.id ? 'blog.admin.links.edit' : 'blog.admin.links.add') }}</h3>
          <button type="button" class="icon-btn" (click)="close()" [attr.aria-label]="i18n.t('blog.admin.closeDialog')" [title]="i18n.t('common.actions.close')">
            <i class="fas fa-xmark" aria-hidden="true"></i></button>
        </div>
        <form class="admin-dialog-body" (ngSubmit)="save()">
          <label class="field"><span>{{ i18n.t('blog.admin.col.title') }}<span class="req" aria-hidden="true">*</span></span>
            <div class="field-input"><i class="fas fa-heading" aria-hidden="true"></i>
              <input name="t" [(ngModel)]="model.title" required [placeholder]="i18n.t('blog.admin.links.titlePlaceholder')" #titleInput
                     autocomplete="off"></div>
          </label>
          <label class="field"><span>{{ i18n.t('blog.admin.links.url') }}<span class="req" aria-hidden="true">*</span></span>
            <div class="field-input"><i class="fas fa-link" aria-hidden="true"></i>
              <input name="u" [(ngModel)]="model.url" required placeholder="https://angular.dev"
                     inputmode="url" autocomplete="url" spellcheck="false"></div>
          </label>
          <div class="grid-2">
            <label class="field"><span>{{ i18n.t('blog.admin.col.category') }}</span>
              <div class="field-input"><i class="fas fa-folder" aria-hidden="true"></i>
                <input name="c" [(ngModel)]="model.category" [placeholder]="i18n.t('blog.admin.links.categoryPlaceholder')"></div>
            </label>
            <label class="field"><span>{{ i18n.t('blog.admin.links.icon') }} <small class="muted">{{ i18n.t('blog.admin.links.iconHint') }}</small></span>
              <div class="field-input"><i class="fas" [ngClass]="model.icon || 'fa-link'" aria-hidden="true"></i>
                <input name="i" [(ngModel)]="model.icon" placeholder="fa-angular"></div>
            </label>
          </div>
          <label class="field"><span>{{ i18n.t('blog.admin.links.description') }} <small class="muted">{{ i18n.t('blog.admin.optional') }}</small></span>
            <div class="field-input"><i class="fas fa-align-left" aria-hidden="true"></i>
              <input name="d" [(ngModel)]="model.description" [placeholder]="i18n.t('blog.admin.links.descriptionPlaceholder')"></div>
          </label>
          <div class="grid-2">
            <label class="field"><span>{{ i18n.t('blog.admin.col.order') }}</span>
              <div class="field-input"><i class="fas fa-sort" aria-hidden="true"></i>
                <input type="number" name="o" [(ngModel)]="model.order"></div>
            </label>
            <label class="switch-row">
              <span>{{ i18n.t('blog.admin.links.visibleOnBlog') }}</span>
              <input type="checkbox" name="v" [(ngModel)]="model.visible"><span class="switch"></span>
            </label>
          </div>
          <div class="admin-dialog-foot">
            <button type="button" class="btn-ghost" (click)="close()">{{ i18n.t('common.actions.cancel') }}</button>
            <button type="submit" class="btn-primary" [disabled]="busy()">
              <i class="fas fa-spinner fa-spin" *ngIf="busy()" aria-hidden="true"></i> {{ i18n.t('common.actions.save') }}
            </button>
          </div>
        </form>
      </div>
    </div>
  `,
  animations: [
    trigger('rowIn', [transition(':enter', [
      style({ opacity: 0, transform: 'translateY(6px)' }),
      animate('220ms ease-out', style({ opacity: 1, transform: 'none' }))])]),
    trigger('modalIn', [transition(':enter', [
      style({ opacity: 0, transform: 'translateY(18px) scale(0.98)' }),
      animate('260ms cubic-bezier(0.16,1,0.3,1)', style({ opacity: 1, transform: 'none' }))])]),
  ],
})
export class LinksComponent implements OnInit {
  private api = inject(AdminApiService);
  private auth = inject(AuthService);
  private toast = inject(ToastService);
  readonly i18n = inject(I18nService);
  private readonly destroyRef = inject(DestroyRef);

  links = signal<Link[]>([]);
  loading = signal(true);
  editing = signal(false);
  busy = signal(false);
  model: LinkModel = this.blank();

  canWrite = computed(() => this.auth.hasRole('Admin', 'Editor'));

  /**
   * `value` feeds search, sort and the filter dropdowns, so it must produce the same text the cell
   * shows — the Visible column renders a badge, not the boolean, so searching "Hidden" works.
   * The actions column has no value and is therefore never sortable. A computed, so headings and
   * badge text follow a language switch.
   */
  readonly columns = computed<BrandTableColumn<Link>[]>(() => {
    const t = (key: string) => this.i18n.t(key);
    const visible = t('blog.admin.links.visible');
    const hidden = t('blog.admin.links.hidden');
    return [
      { key: 'title', label: t('blog.admin.col.link'), value: l => l.title },
      { key: 'category', label: t('blog.admin.col.category'), value: l => l.category ?? '', filterable: true },
      { key: 'order', label: t('blog.admin.col.order'), value: l => l.order },
      { key: 'visible', label: t('blog.admin.col.visibility'), value: l => (l.visible ? visible : hidden), filterable: true },
      { key: 'actions', label: '' },
    ];
  });

  ngOnInit(): void { this.load(); }

  load(): void {
    this.loading.set(true);
    this.api.listLinks()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: l => { this.links.set(l); this.loading.set(false); },
        error: e => { this.loading.set(false); this.toast.fromError(e); },
      });
  }

  openCreate(): void { this.model = this.blank(); this.open(); }

  openEdit(l: Link): void {
    this.model = {
      id: l.id, title: l.title, url: l.url, category: l.category ?? '',
      description: l.description ?? '', icon: l.icon ?? '', order: l.order, visible: l.visible,
    };
    this.open();
  }

  private readonly titleInput = viewChild<ElementRef<HTMLInputElement>>('titleInput');
  /** The control that opened the dialog, so focus can go back to it on close. */
  private opener: HTMLElement | null = null;

  private open(): void {
    this.opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.editing.set(true);
    // The dialog renders on the next change-detection pass; move focus into it once it exists.
    setTimeout(() => this.titleInput()?.nativeElement.focus());
  }

  close(): void {
    this.editing.set(false);
    this.opener?.focus();
    this.opener = null;
  }

  /** Escape dismisses the dialog, as the scrim click and the close button do. */
  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.editing() && !this.busy()) this.close();
  }

  save(): void {
    if (!this.model.title.trim() || !this.model.url.trim()) {
      this.toast.error('blog.admin.links.required'); return;
    }
    this.busy.set(true);
    const body: Partial<Link> = {
      title: this.model.title.trim(),
      url: this.model.url.trim(),
      category: this.model.category.trim() || null,
      description: this.model.description.trim() || null,
      icon: this.model.icon.trim() || null,
      order: Number(this.model.order) || 0,
      visible: this.model.visible,
    };
    const done = () => { this.busy.set(false); this.close(); this.load(); };
    const fail = (e: unknown) => { this.busy.set(false); this.toast.fromError(e); };
    const req = this.model.id ? this.api.updateLink(this.model.id, body) : this.api.createLink(body);
    req.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: () => { this.toast.success('blog.admin.toast.saved'); done(); }, error: fail });
  }

  remove(l: Link): void {
    if (!confirm(this.i18n.t('blog.admin.confirmDelete', { name: l.title }))) return;
    this.api.deleteLink(l.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => { this.toast.success('blog.admin.links.deleted'); this.load(); },
        error: e => this.toast.fromError(e),
      });
  }

  trackRow = (l: Link) => l.id;

  private blank(): LinkModel {
    return { title: '', url: '', category: '', description: '', icon: '', order: 0, visible: true };
  }
}
