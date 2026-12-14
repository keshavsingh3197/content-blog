import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal, ViewEncapsulation } from '@angular/core';
import { CommonModule } from '@angular/common';
import { animate, style, transition, trigger } from '@angular/animations';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AdminApiService } from '../services/admin-api.service';
import { AuthService } from '../../core/services/auth.service';
import { ToastService } from '../services/toast.service';
import { LoadingStateComponent } from '../../shared/components/loading-state/loading-state.component';
import { MediaListItem } from '../admin.models';

@Component({
  selector: 'app-admin-media',
  standalone: true,
  styleUrl: './media.scss',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, LoadingStateComponent],
  template: `
    <section class="page-head">
      <div><h1 class="page-title">Media</h1>
        <p class="page-sub">Upload and manage images used across your content.</p></div>
    </section>

    <div class="panel" *ngIf="canWrite()">
      <!-- The input stays focusable (visually hidden, not [hidden]) so Tab + Space/Enter opens the picker. -->
      <label class="dropzone" [class.drag]="dragging()" [class.busy]="uploading()"
             (dragover)="onDragOver($event)" (dragleave)="dragging.set(false)" (drop)="onDrop($event)">
        <input type="file" accept="image/*" (change)="onPick($event)" [disabled]="uploading()"
               aria-describedby="media-upload-hint">
        <span class="dz-ico" aria-hidden="true"><i class="fas fa-cloud-arrow-up"></i></span>
        <strong>Drop an image here or click to upload</strong>
        <small id="media-upload-hint" class="muted">PNG, JPG, GIF or WebP · up to 5 MB</small>
        <span class="dz-progress" role="status" aria-live="polite">
          <ng-container *ngIf="uploading()"><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Uploading…</ng-container>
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
          <button type="button" class="icon-btn" (click)="copy(m)" title="Copy URL"
                  [attr.aria-label]="'Copy URL of ' + m.fileName"><i class="fas fa-copy" aria-hidden="true"></i></button>
          <button type="button" class="icon-btn danger" (click)="remove(m)" title="Delete" *ngIf="canWrite()"
                  [attr.aria-label]="'Delete ' + m.fileName">
            <i class="fas fa-trash" aria-hidden="true"></i></button>
        </div>
      </figure>

      <div class="empty-card" *ngIf="!loading() && items().length === 0">
        <i class="fas fa-photo-film" aria-hidden="true"></i><p>No media yet.</p>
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
  private readonly destroyRef = inject(DestroyRef);

  items = signal<MediaListItem[]>([]);
  loading = signal(true);
  uploading = signal(false);
  dragging = signal(false);

  canWrite = computed(() => this.auth.hasRole('Admin', 'Editor'));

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
    if (file.size > 5 * 1024 * 1024) { this.toast.error('File exceeds the 5 MB limit.'); return; }
    this.uploading.set(true);
    this.api.uploadMedia(file)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => { this.uploading.set(false); this.toast.success('Uploaded.'); this.load(); },
        error: e => { this.uploading.set(false); this.toast.fromError(e); },
      });
  }

  remove(m: MediaListItem): void {
    if (!confirm(`Delete ${m.fileName}?`)) return;
    this.api.deleteMedia(m.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => { this.toast.success('Deleted.'); this.load(); },
        error: e => this.toast.fromError(e),
      });
  }

  copy(m: MediaListItem): void {
    if (!window.isSecureContext || !navigator.clipboard) {
      this.toast.error('Clipboard is unavailable in this browser context.');
      return;
    }
    navigator.clipboard.writeText(this.url(m)).then(
      () => this.toast.success('URL copied.'),
      () => this.toast.error('Could not copy.'));
  }

  url(m: MediaListItem): string { return this.api.mediaUrl(m.url); }

  size(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  }

  trackId = (_: number, m: MediaListItem) => m.id;
}
