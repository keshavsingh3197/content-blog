import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject, signal, ViewEncapsulation } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MarkdownModule } from 'ngx-markdown';
import { AdminApiService } from '../services/admin-api.service';
import { ToastService } from '../services/toast.service';
import { I18nService } from '../../core/services/i18n.service';

@Component({
  selector: 'app-admin-content-edit',
  standalone: true,
  styleUrl: './content-editor.scss',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, FormsModule, RouterModule, MarkdownModule],
  template: `
    <section class="page-head">
      <div>
        <a class="crumb" routerLink="/admin/content"><i class="fas fa-chevron-left" aria-hidden="true"></i> {{ i18n.t('blog.admin.content.title') }}</a>
        <h1 class="page-title">{{ i18n.t(id ? 'blog.admin.content.edit' : 'blog.admin.content.new') }}</h1>
      </div>
      <div class="head-actions">
        <!-- Navigation, so a link (middle-click / open in new tab work), styled as a button. -->
        <a class="btn-ghost" routerLink="/admin/content">{{ i18n.t('common.actions.cancel') }}</a>
        <button type="button" class="btn-primary" (click)="save()" [disabled]="busy()" [attr.aria-busy]="busy()">
          <i class="fas fa-spinner fa-spin" *ngIf="busy()" aria-hidden="true"></i>
          <i class="fas fa-floppy-disk" *ngIf="!busy()" aria-hidden="true"></i> {{ i18n.t('common.actions.save') }}
        </button>
      </div>
    </section>

    <div class="edit-grid">
      <div class="panel">
        <h2 class="panel-head"><i class="fas fa-pen-nib" aria-hidden="true"></i> {{ i18n.t('blog.admin.content.details') }}</h2>
        <div class="panel-body">
          <label class="field"><span>{{ i18n.t('blog.admin.col.title') }}</span>
            <div class="field-input"><i class="fas fa-heading" aria-hidden="true"></i>
              <input name="t" [(ngModel)]="title" (ngModelChange)="onTitle()" [placeholder]="i18n.t('blog.admin.content.titlePlaceholder')"></div>
          </label>
          <div class="grid-2">
            <label class="field"><span>{{ i18n.t('blog.admin.content.slug') }}</span>
              <div class="field-input"><i class="fas fa-link" aria-hidden="true"></i>
                <input name="s" [(ngModel)]="slug" placeholder="a-great-topic"></div>
            </label>
            <label class="field"><span>{{ i18n.t('blog.admin.col.folder') }}</span>
              <div class="field-input"><i class="fas fa-folder" aria-hidden="true"></i>
                <input name="f" [(ngModel)]="folder" placeholder="CSharp"></div>
            </label>
          </div>
          <div class="grid-2">
            <label class="field"><span>{{ i18n.t('blog.admin.content.tagsLabel') }}</span>
              <div class="field-input"><i class="fas fa-tags" aria-hidden="true"></i>
                <input name="tg" [(ngModel)]="tags" placeholder="csharp, oop"></div>
            </label>
            <label class="field"><span>{{ i18n.t('blog.admin.col.order') }}</span>
              <div class="field-input"><i class="fas fa-sort" aria-hidden="true"></i>
                <input type="number" name="o" [(ngModel)]="order"></div>
            </label>
          </div>
          <label class="switch-row">
            <!--
              This flag lives on the Mongo document and nothing else reads it. The public blog is
              static: it renders markdown under src/ listed in structure.json, and never queries
              /api/content. So the label must not promise a reader-visible effect it cannot deliver
              — publishing to the site means committing markdown and regenerating structure.json.
            -->
            <span>{{ i18n.t('blog.admin.status.published') }} <small class="muted">{{ i18n.t('blog.admin.content.publishedHint') }}</small></span>
            <input type="checkbox" name="p" [(ngModel)]="published"><span class="switch"></span>
          </label>
        </div>
      </div>

      <div class="panel editor-panel">
        <div class="panel-head">
          <i class="fas fa-code" aria-hidden="true"></i> <span id="md-panel-title">{{ i18n.t('blog.admin.content.markdown') }}</span>
          <div class="seg" role="group" [attr.aria-label]="i18n.t('blog.admin.content.editorView')">
            <button type="button" [class.on]="view === 'write'" [attr.aria-pressed]="view === 'write'" (click)="view = 'write'">{{ i18n.t('blog.admin.content.write') }}</button>
            <button type="button" [class.on]="view === 'preview'" [attr.aria-pressed]="view === 'preview'" (click)="view = 'preview'">{{ i18n.t('blog.admin.content.preview') }}</button>
            <button type="button" [class.on]="view === 'split'" [attr.aria-pressed]="view === 'split'" (click)="view = 'split'" class="hide-sm">{{ i18n.t('blog.admin.content.split') }}</button>
          </div>
        </div>
        <div class="editor-body" [ngClass]="view">
          <textarea *ngIf="view !== 'preview'" class="md-input" name="b" [(ngModel)]="body" aria-labelledby="md-panel-title"
                    spellcheck="true"
                    [placeholder]="i18n.t('blog.admin.content.bodyPlaceholder')"></textarea>
          <div *ngIf="view !== 'write'" class="md-preview markdown-body">
            <markdown [data]="body || i18n.t('blog.admin.content.previewEmpty')"></markdown>
          </div>
        </div>
      </div>
    </div>
  `,
})
export class ContentEditComponent implements OnInit {
  private api = inject(AdminApiService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private toast = inject(ToastService);
  readonly i18n = inject(I18nService);
  private readonly destroyRef = inject(DestroyRef);

  id: string | null = null;
  title = '';
  slug = '';
  folder = '';
  tags = '';
  order = 0;
  published = false;
  body = '';
  view: 'write' | 'preview' | 'split' = 'split';
  busy = signal(false);
  /** True once an existing topic's content is fully loaded; stays false if that load failed. */
  contentLoaded = false;
  /** True when loading an existing topic failed, preventing a save that would blank the topic. */
  loadFailed = false;
  private slugTouched = false;

  ngOnInit(): void {
    this.id = this.route.snapshot.paramMap.get('id');
    if (!this.id) return;
    this.busy.set(true);
    this.api.getContent(this.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: c => {
          this.title = c.title; this.slug = c.slug; this.folder = c.folder;
          this.tags = (c.tags ?? []).join(', '); this.order = c.order;
          this.published = c.published; this.body = c.body ?? '';
          this.slugTouched = true;
          this.contentLoaded = true;
          this.busy.set(false);
        },
        error: e => {
          this.busy.set(false);
          // A failed load leaves the form empty; don't let a save PUT a blank body over the topic.
          this.loadFailed = true;
          this.toast.fromError(e, 'blog.admin.content.loadFailed');
        },
      });
  }

  onTitle(): void {
    if (!this.slugTouched || !this.slug) {
      this.slug = this.title.toLowerCase().trim()
        .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    }
  }

  save(): void {
    if (this.busy()) return;
    // Editing an existing topic but the load failed → the form is empty; never overwrite blindly.
    if (this.id && this.loadFailed) {
      this.toast.error('blog.admin.content.refreshBeforeSave');
      return;
    }
    if (!this.title.trim()) { this.toast.error('blog.admin.content.titleRequired'); return; }
    this.busy.set(true);
    const body = {
      title: this.title.trim(),
      slug: this.slug.trim(),
      folder: this.folder.trim(),
      body: this.body,
      tags: this.tags.split(',').map(t => t.trim()).filter(Boolean),
      order: Number(this.order) || 0,
      published: this.published,
    };
    const req = this.id ? this.api.updateContent(this.id, body) : this.api.createContent(body);
    req.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => { this.toast.success('blog.admin.toast.saved'); this.router.navigate(['/admin/content']); },
        error: e => { this.busy.set(false); this.toast.fromError(e); },
      });
  }
}
