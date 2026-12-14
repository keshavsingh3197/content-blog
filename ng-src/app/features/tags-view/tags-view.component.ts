import {
  Component, OnInit, ChangeDetectionStrategy, ChangeDetectorRef, DestroyRef, inject
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterModule } from '@angular/router';
import { Subject, combineLatest } from 'rxjs';
import { startWith, switchMap } from 'rxjs/operators';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ContentService } from '../../core/services/content.service';
import { I18nService } from '../../core/services/i18n.service';
import { FileNode, TagSummary } from '../../core/models/file-node.model';
import { BreadcrumbComponent, BreadcrumbItem } from '../../shared/components/breadcrumb/breadcrumb.component';
import { RevealDirective } from '../../shared/directives/reveal.directive';
import { LoadingStateComponent } from '../../shared/components/loading-state/loading-state.component';
import { LoadErrorComponent } from '../../shared/components/load-error/load-error.component';
import { parseDocName } from '../../core/utils/doc-name';

/**
 * The tag index: every tag in the library, and the documents behind one of them.
 *
 * Tags come from each document's front matter (or, for a document that has none, from the folders
 * it lives in) and are baked into `structure.json` by `generate_structure.py`. Nothing here calls
 * an API — the tag browser works on the static site exactly as it does locally.
 */
@Component({
  selector: 'app-tags-view',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, FormsModule, RouterModule, BreadcrumbComponent, RevealDirective, LoadingStateComponent, LoadErrorComponent],
  template: `
    <div class="container mt-4">
      <app-breadcrumb [items]="breadcrumbs"></app-breadcrumb>

      <h1 class="section-heading mb-2">
        <i class="fas fa-tags me-2" aria-hidden="true"></i>{{ i18n.t('blog.tags.title') }}
      </h1>
      <p class="tags-subtitle">{{ i18n.t('blog.tags.subtitle') }}</p>

      <!--
        A library with a few dozen tags turns the cloud into a wall. The filter narrows it as you
        type; it never hides the "All" chip, which is how you get back out of a narrowed view.
      -->
      <label class="inline-filter tags-filter" *ngIf="allTags.length > 12">
        <i class="fas fa-filter" aria-hidden="true"></i>
        <span class="visually-hidden">{{ i18n.t('blog.tags.filter') }}</span>
        <input
          type="search"
          autocomplete="off"
          [placeholder]="i18n.t('blog.tags.filter')"
          [(ngModel)]="tagFilter"
          (ngModelChange)="applyTagFilter()"
          (keydown.escape)="clearTagFilter()"
        >
        <button type="button" *ngIf="tagFilter" (click)="clearTagFilter()"
                [attr.aria-label]="i18n.t('common.actions.clear')">
          <i class="fas fa-times" aria-hidden="true"></i>
        </button>
      </label>

      <!-- Polite live region: typing into the filter announces how many tags are left, and the
           "no match" message is read out instead of appearing silently. -->
      <div aria-live="polite" aria-atomic="true">
        <p class="tags-empty" *ngIf="allTags.length && !visibleTags.length">
          <i class="fas fa-circle-info" aria-hidden="true"></i>{{ i18n.t('blog.tags.noTagMatches') }}
        </p>
        <p class="visually-hidden" *ngIf="tagFilter && visibleTags.length">
          {{ i18n.t('blog.search.count', { count: visibleTags.length }) }}
        </p>
      </div>

      <!-- Loading tags -->
      <app-loading-state *ngIf="loading" variant="rows" [count]="5"
                         [message]="i18n.t('common.state.loading')" />

      <app-load-error *ngIf="!loading && loadFailed" [message]="i18n.t('blog.library.loadFailed')"
                      (retry)="retry()" />

      <!-- The cloud stays on screen while a tag is selected, so switching tags is one click.
           aria-current marks the selected chip for assistive tech, not just by colour. -->
      <nav class="tag-cloud" *ngIf="!loading && allTags.length" [attr.aria-label]="i18n.t('blog.tags.title')">
        <a
          class="tag-chip tag-chip-lg"
          [class.tag-chip-active]="!activeSlug"
          [attr.aria-current]="!activeSlug ? 'page' : null"
          [routerLink]="['/tags']"
        >{{ i18n.t('blog.tags.all') }}<span class="tag-count">{{ totalDocuments }}</span></a>
        <a
          *ngFor="let tag of visibleTags"
          class="tag-chip tag-chip-lg"
          [class.tag-chip-active]="tag.slug === activeSlug"
          [attr.aria-current]="tag.slug === activeSlug ? 'page' : null"
          [routerLink]="['/tags']"
          [queryParams]="{ tag: tag.slug }"
        >{{ tag.label }}<span class="tag-count">{{ tag.count }}</span></a>
      </nav>

      <div class="alert alert-info" *ngIf="!loading && !loadFailed && !allTags.length">
        <i class="fas fa-info-circle me-2" aria-hidden="true"></i>{{ i18n.t('blog.folder.empty') }}
      </div>

      <!-- Documents behind the selected tag -->
      <ng-container *ngIf="!loading && !loadFailed && activeSlug">
        <h2 class="section-heading mt-4 mb-3">
          <i class="fas fa-file-lines me-2 text-primary" aria-hidden="true"></i>{{ activeLabel }}
          <span class="section-count">{{ matches.length }}</span>
        </h2>

        <div class="alert alert-warning" *ngIf="!matches.length">
          <i class="fas fa-exclamation-triangle me-2" aria-hidden="true"></i>{{ i18n.t('blog.tags.noMatches') }}
        </div>

        <div class="doc-list" *ngIf="matches.length">
          <a
            class="doc-card"
            *ngFor="let file of matches; let i = index"
            [appReveal]="i * 30"
            [routerLink]="['/file']"
            [queryParams]="{ path: file.path }"
          >
            <span class="doc-index" [class.doc-index-plain]="!docNumber(file)">
              {{ docNumber(file) || (i + 1) }}
            </span>
            <span class="doc-body">
              <span class="doc-title">{{ docTitle(file) }}</span>
              <span class="doc-file">{{ file.path }}</span>
              <span class="doc-summary" *ngIf="file.summary">{{ file.summary }}</span>
            </span>
            <i class="fas fa-arrow-right doc-go" aria-hidden="true"></i>
          </a>
        </div>
      </ng-container>
    </div>
  `
})
export class TagsViewComponent implements OnInit {
  readonly i18n = inject(I18nService);

  allTags: TagSummary[] = [];
  /** `allTags` after the filter box; the same array when the box is empty. */
  visibleTags: TagSummary[] = [];
  tagFilter = '';
  matches: FileNode[] = [];
  activeSlug = '';
  activeLabel = '';
  totalDocuments = 0;
  breadcrumbs: BreadcrumbItem[] = [];
  loading = true;
  /** structure.json could not be fetched — offer a retry instead of an "empty" library. */
  loadFailed = false;

  private readonly retry$ = new Subject<void>();
  private readonly route = inject(ActivatedRoute);
  private readonly contentService = inject(ContentService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly destroyRef = inject(DestroyRef);

  ngOnInit(): void {
    // Both inputs are needed together: the tag in the URL means nothing until the tree is loaded,
    // and the tree tells us nothing to show until a tag is picked.
    this.loading = true;
    const structure$ = this.retry$.pipe(
      startWith(undefined),
      switchMap(() => this.contentService.getStructure()),
    );
    combineLatest([structure$, this.route.queryParams])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(([nodes, params]) => {
        this.loading = false;
        this.loadFailed = this.contentService.structureFailed();
        this.allTags = this.contentService.buildTagIndex(nodes);
        this.applyTagFilter();
        this.totalDocuments = this.contentService.countFiles(nodes);

        this.activeSlug = ContentService.tagSlug(params['tag'] ?? '');
        if (!params['tag']) this.activeSlug = '';

        this.activeLabel =
          this.allTags.find(t => t.slug === this.activeSlug)?.label ?? this.activeSlug;
        this.matches = this.activeSlug
          ? this.contentService.filesWithTag(this.activeSlug, nodes)
          : [];

        this.breadcrumbs = this.activeSlug
          ? [{ label: this.i18n.t('blog.tags.title'), path: 'tags', route: '/tags', query: {} },
             { label: this.activeLabel, path: 'tags', isFile: true, exact: true }]
          : [];

        this.cdr.markForCheck();
      });
  }

  retry(): void {
    this.loading = true;
    this.loadFailed = false;
    this.cdr.markForCheck();
    this.retry$.next();
  }

  applyTagFilter(): void {
    const needle = this.tagFilter.trim().toLowerCase();
    this.visibleTags = needle
      ? this.allTags.filter(tag => tag.label.toLowerCase().includes(needle) || tag.slug.includes(needle))
      : this.allTags;
    this.cdr.markForCheck();
  }

  clearTagFilter(): void {
    this.tagFilter = '';
    this.applyTagFilter();
  }

  docTitle(file: FileNode): string {
    return file.title || parseDocName(file.name).title;
  }

  docNumber(file: FileNode): string {
    return parseDocName(file.name).order;
  }
}
