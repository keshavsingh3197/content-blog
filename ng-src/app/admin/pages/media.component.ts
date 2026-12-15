import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal, ViewEncapsulation } from '@angular/core';
import { CommonModule } from '@angular/common';
import { animate, style, transition, trigger } from '@angular/animations';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AdminApiService } from '../services/admin-api.service';
import { AuthService } from '../../core/services/auth.service';
import { ToastService } from '../services/toast.service';
import { LoadingStateComponent } from '../../shared/components/loading-state/loading-state.component';
import { MediaListItem } from '../admin.models';
import { I18nService } from '../../core/services/i18n.service';

/** The client-side size check; the API enforces its own limit (and says so) as well. */
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

@Component({
  selector: 'app-admin-media',
  standalone: true,
  styleUrl: './media.scss',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, LoadingStateComponent],
  template: `
    <section class="page-head">
      <div><h1 class="page-title">{{ i18n.t('blog.admin.nav.media') }}</h1>
        <p class="page-sub">{{ i18n.t('blog.admin.media.subtitle') }}</p></div>
    </section>

    <div class="panel" *ngIf="canWrite()">
      <!-- The input stays focusable (visually hidden, not [hidden]) so Tab + Space/Enter opens the picker. -->
      <label class="dropzone" [class.drag]="dragging()" [class.busy]="uploading()"
             (dragover)="onDragOver($event)" (dragleave)="dragging.set(false)" (drop)="onDrop($event)">
        <input type="file" accept="image/*" (change)="onPick($event)" [disabled]="uploading()"
               aria-describedby="media-upload-hint">
        <span class="dz-ico" aria-hidden="true"><i class="fas fa-cloud-arrow-up"></i></span>
        <strong>{{ i18n.t('blog.admin.media.drop') }}</strong>
        <small id="media-upload-hint" class="muted">{{ i18n.t('blog.admin.media.hint', { size: size(maxBytes) }) }}</small>
        <span class="dz-progress" role="status" aria-live="polite">
          <ng-container *ngIf="uploading()"><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> {{ i18n.t('blog.admin.media.uploading') }}</ng-container>
        </span>
      </label>
    </div>

    <app-loading-state *ngIf="loading()" variant="cards" [count]="6" />

    <div class="media-grid" *ngIf="!loading()">
      <figure class="media-card" *ngFor="let m of items(); trackBy: trackId" @rowIn>
        <div class="media-thumb">
          <img [src]="url(m)" [alt]="m.fileName" loading="lazy" decoding="async">
        </div>
        <figcaption>
          <span class="media-name" [title]="m.fileName">{{ m.fileName }}</span>
          <span class="media-meta">{{ size(m.size) }}</span>
        </figcaption>
        <div class="media-actions">
          <button type="button" class="icon-btn" (click)="copy(m)" [title]="i18n.t('blog.admin.media.copyUrl')"
                  [attr.aria-label]="i18n.t('blog.admin.media.copyUrlOf', { name: m.fileName })"><i class="fas fa-copy" aria-hidden="true"></i></button>
          <button type="button" class="icon-btn danger" (click)="remove(m)" [title]="i18n.t('common.actions.delete')" *ngIf="canWrite()"
                  [attr.aria-label]="i18n.t('blog.admin.deleteItem', { name: m.fileName })">
            <i class="fas fa-trash" aria-hidden="true"></i></button>
        </div>
      </figure>

      <div class="empty-card" *ngIf="!loading() && items().length === 0">
        <i class="fas fa-photo-film" aria-hidden="true"></i><p>{{ i18n.t('blog.admin.media.empty') }}</p>
      </div>
    </div>
  `,
  animations: [trigger('rowIn', [transition(':enter', [
    style({ opacity: 0, transform: 'scale(0.96)' }),
    animate('220ms ease-out', style({ opacity: 1, transform: 'none' })),
  ])])],
})
export class MediaComponent implements OnInit {
  private api = inject(AdminApiService);
  private auth = inject(AuthService);
  private toast = inject(ToastService);
  readonly i18n = inject(I18nService);
  private readonly destroyRef = inject(DestroyRef);

  items = signal<MediaListItem[]>([]);
  loading = signal(true);
  uploading = signal(false);
  dragging = signal(false);

  canWrite = computed(() => this.auth.hasRole('Admin', 'Editor'));
  readonly maxBytes = MAX_UPLOAD_BYTES;

  ngOnInit(): void { this.load(); }

  load(): void {
    this.loading.set(true);
    this.api.listMedia()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: m => { this.items.set(m); this.loading.set(false); },
        error: e => { this.loading.set(false); this.toast.fromError(e); },
      });
  }

  onDragOver(e: DragEvent): void { e.preventDefault(); this.dragging.set(true); }

  onDrop(e: DragEvent): void {
    e.preventDefault();
    this.dragging.set(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) this.upload(file);
  }

  onPick(e: Event): void {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (file) this.upload(file);
    (e.target as HTMLInputElement).value = '';
  }

  private upload(file: File): void {
    if (file.size > MAX_UPLOAD_BYTES) {
      this.toast.error('blog.admin.media.tooLarge', { size: this.size(MAX_UPLOAD_BYTES) });
      return;
    }
    this.uploading.set(true);
    this.api.uploadMedia(file)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => { this.uploading.set(false); this.toast.success('blog.admin.media.uploaded'); this.load(); },
        error: e => { this.uploading.set(false); this.toast.fromError(e); },
      });
  }

  remove(m: MediaListItem): void {
    if (!confirm(this.i18n.t('blog.admin.confirmDelete', { name: m.fileName }))) return;
    this.api.deleteMedia(m.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => { this.toast.success('blog.admin.toast.deleted'); this.load(); },
        error: e => this.toast.fromError(e),
      });
  }

  copy(m: MediaListItem): void {
    if (!window.isSecureContext || !navigator.clipboard) {
      this.toast.error('blog.admin.media.clipboardUnavailable');
      return;
    }
    navigator.clipboard.writeText(this.url(m)).then(
      () => this.toast.success('blog.admin.media.urlCopied'),
      () => this.toast.error('blog.admin.media.copyFailed'));
  }

  url(m: MediaListItem): string { return this.api.mediaUrl(m.url); }

  /** A file size in the active language's number format and unit names (`Intl` unit style). */
  size(bytes: number): string {
    const unit = (value: number, name: string, digits: number) =>
      this.i18n.formatNumber(value, { style: 'unit', unit: name, unitDisplay: 'short', maximumFractionDigits: digits });
    if (bytes < 1024) return unit(bytes, 'byte', 0);
    if (bytes < 1024 * 1024) return unit(bytes / 1024, 'kilobyte', 0);
    return unit(bytes / 1024 / 1024, 'megabyte', 1);
  }

  trackId = (_: number, m: MediaListItem) => m.id;
}
