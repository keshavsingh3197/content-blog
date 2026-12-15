import {
  Component, OnInit, OnDestroy, ElementRef, ViewChild, HostListener,
  ChangeDetectionStrategy, ChangeDetectorRef, effect, inject, untracked
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, RouterModule } from '@angular/router';
import { EMPTY, Subject, combineLatest } from 'rxjs';
import { takeUntil, switchMap, catchError, startWith } from 'rxjs/operators';
import { MarkdownModule, MermaidAPI } from 'ngx-markdown';
import { ContentService } from '../../core/services/content.service';
import { PageStatsService } from '../../core/services/page-stats.service';
import { MermaidLoaderService } from '../../core/services/mermaid-loader.service';
import { ThemeService } from '../../core/services/theme.service';
import { I18nService } from '../../core/services/i18n.service';
import { LibraryService } from '../../core/services/library.service';
import { ReaderPrefsService, MEASURE_STEPS, TEXT_SCALES } from '../../core/services/reader-prefs.service';
import { FileNode } from '../../core/models/file-node.model';
import { BreadcrumbComponent, BreadcrumbItem } from '../../shared/components/breadcrumb/breadcrumb.component';
import { CommentsComponent } from './comments/comments.component';
import { parseDocName } from '../../core/utils/doc-name';
import { normalizeContentPath } from '../../core/content-path';
import { RevealDirective } from '../../shared/directives/reveal.directive';
import { LoadingStateComponent } from '../../shared/components/loading-state/loading-state.component';
import { LoadErrorComponent } from '../../shared/components/load-error/load-error.component';

export interface TocItem {
  level: number;
  text: string;
  id: string;
}

/** A tag as rendered: the author's spelling plus the slug the `/tags` route matches on. */
interface TagChip {
  label: string;
  slug: string;
}

@Component({
  selector: 'app-content-view',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, RouterModule, BreadcrumbComponent, MarkdownModule, CommentsComponent, RevealDirective, LoadingStateComponent, LoadErrorComponent],
  template: `
    <div class="container container-reader mt-4">
      <app-breadcrumb [items]="breadcrumbs"></app-breadcrumb>

      <!-- One polite live region for the transient confirmations on this page (code copied, link
           copied, saved to the reading list) — the buttons change their own text, but a screen
           reader only hears that if the change is announced. -->
      <p class="visually-hidden" aria-live="polite" aria-atomic="true">{{ announcement }}</p>

      <!-- Skeleton loader -->
      <div class="content-skeleton" *ngIf="loading" role="status" aria-busy="true"
           [attr.aria-label]="i18n.t('common.state.loading')">
        <div class="skeleton-header"></div>
        <div class="skeleton-line w-75"></div>
        <div class="skeleton-line w-100"></div>
        <div class="skeleton-line w-90"></div>
        <div class="skeleton-line w-60"></div>
        <div class="skeleton-line w-100"></div>
        <div class="skeleton-line w-80"></div>
      </div>

      <!-- A failed fetch is usually transient (offline, a cold CDN edge), so offer the retry
           right here; a malformed path cannot succeed on retry and gets the way home instead. -->
      <app-load-error *ngIf="error && currentPath" [message]="i18n.t(error)" (retry)="retry()" />
      <div class="empty-state" *ngIf="error && !currentPath" role="alert">
        <i class="fas fa-triangle-exclamation empty-state-icon" aria-hidden="true"></i>
        <p class="empty-state-text">{{ i18n.t(error) }}</p>
        <div class="empty-state-actions">
          <a class="btn-solid" [routerLink]="['/']">
            <i class="fas fa-house" aria-hidden="true"></i>{{ i18n.t('blog.notFound.home') }}
          </a>
        </div>
      </div>

      <div class="content-layout" *ngIf="!loading && !error">
        <!--
          Section rail. Only rendered on very wide viewports, where the article has already grown
          to a comfortable measure and the remaining space would otherwise sit empty.
        -->
        <aside class="section-rail" *ngIf="siblings.length > 1">
          <div class="rail-panel">
            <div class="rail-title" id="rail-title">
              <i class="fas fa-folder-open me-2" aria-hidden="true"></i>{{ folderName }}
            </div>
            <nav class="rail-nav" aria-labelledby="rail-title">
              <a
                *ngFor="let doc of siblings"
                class="rail-link"
                [class.rail-active]="doc.path === currentPath"
                [attr.aria-current]="doc.path === currentPath ? 'page' : null"
                [routerLink]="['/file']"
                [queryParams]="{ path: doc.path }"
              >{{ docLabel(doc) }}</a>
            </nav>
          </div>
        </aside>

        <!-- Mobile TOC (collapsible, shown only on small screens) -->
        <div class="mobile-toc" *ngIf="toc.length > 1">
          <button type="button" class="mobile-toc-toggle" (click)="tocOpen = !tocOpen"
                  [attr.aria-expanded]="tocOpen" aria-controls="mobile-toc-nav">
            <i class="fas fa-list me-2" aria-hidden="true"></i>{{ i18n.t('blog.content.contents') }}
            <span class="mobile-toc-count">{{ toc.length }}</span>
            <i class="fas ms-auto" [class.fa-chevron-down]="!tocOpen" [class.fa-chevron-up]="tocOpen" aria-hidden="true"></i>
          </button>
          <!-- The single inner wrapper is required by the 0fr->1fr grid animation in _toc.scss:
               the collapsing row has to be one child, not one per link. While collapsed the list
               is only clipped, so it is made inert too — otherwise Tab walks through every one of
               its invisible links before reaching the article. -->
          <nav class="mobile-toc-nav" id="mobile-toc-nav" [class.open]="tocOpen"
               [attr.inert]="tocOpen ? null : ''"
               [attr.aria-label]="i18n.t('blog.content.contents')">
            <div class="mobile-toc-inner">
              <a
                *ngFor="let item of toc"
                [href]="'#' + item.id"
                class="toc-link"
                [class.toc-h1]="item.level === 1"
                [class.toc-h2]="item.level === 2"
                [class.toc-h3]="item.level === 3"
                (click)="scrollToHeading($event, item.id); tocOpen = false"
              >{{ item.text }}</a>
            </div>
          </nav>
        </div>
        <!-- TOC sidebar (desktop) -->
        <aside class="toc-sidebar" *ngIf="toc.length > 1">
          <div class="toc-panel">
            <div class="toc-title" id="toc-title"><i class="fas fa-list me-2" aria-hidden="true"></i>{{ i18n.t('blog.content.contents') }}</div>
            <nav class="toc-nav" aria-labelledby="toc-title">
              <a
                *ngFor="let item of toc"
                [href]="'#' + item.id"
                class="toc-link"
                [class.toc-h1]="item.level === 1"
                [class.toc-h2]="item.level === 2"
                [class.toc-h3]="item.level === 3"
                [class.toc-active]="activeTocId === item.id"
                [attr.aria-current]="activeTocId === item.id ? 'location' : null"
                (click)="scrollToHeading($event, item.id)"
              >{{ item.text }}</a>
            </nav>
          </div>
        </aside>

        <!-- Main content -->
        <div class="content-main">
          <div class="content-view-panel">
            <div class="content-meta">
              <span class="meta-item"><i class="fas fa-file-alt"></i>&nbsp;{{ fileName }}</span>
              <span class="meta-item">
                <i class="fas fa-clock"></i>&nbsp;{{ i18n.t('blog.content.readingTime', { minutes: readingTime }) }}
              </span>
              <span class="meta-item">
                <i class="fas fa-align-left"></i>&nbsp;{{ i18n.t('blog.content.words', { count: wordCount }) }}
              </span>
              <span class="meta-item" *ngIf="updated">
                <i class="fas fa-calendar-day"></i>&nbsp;{{ i18n.t('blog.content.updated', { date: updated }) }}
              </span>
              <!-- Absent until the API answers: a missing counter is better than a wrong "0 views". -->
              <span class="meta-item" *ngIf="views !== null">
                <i class="fas fa-eye"></i>&nbsp;{{ i18n.t('blog.content.views', { count: views }) }}
              </span>
              <!--
                Pushed to the end of the bar so the actions never sit between two read-only facts.
                Hidden from print itself: buttons are noise on paper.
              -->
              <div class="meta-actions no-print">
                <button
                  class="meta-action"
                  type="button"
                  [class.meta-action-on]="library.isBookmarked(currentPath)"
                  (click)="toggleBookmark()"
                  [attr.aria-pressed]="library.isBookmarked(currentPath)"
                  [title]="library.isBookmarked(currentPath)
                    ? i18n.t('blog.bookmarks.remove') : i18n.t('blog.bookmarks.add')"
                >
                  <!-- Solid when saved, outline when not: the state has to read at a glance,
                       and Font Awesome 6 Free ships both weights of this glyph. -->
                  <i aria-hidden="true"
                     [ngClass]="library.isBookmarked(currentPath) ? 'fas fa-bookmark' : 'far fa-bookmark'"></i>
                  <span class="meta-action-label">
                    {{ library.isBookmarked(currentPath)
                        ? i18n.t('blog.bookmarks.saved') : i18n.t('blog.bookmarks.add') }}
                  </span>
                </button>

                <button class="meta-action" type="button" (click)="share()"
                        [title]="i18n.t('blog.content.share')">
                  <i class="fas" [ngClass]="linkCopied ? 'fa-check' : 'fa-link'" aria-hidden="true"></i>
                  <span class="meta-action-label">
                    {{ linkCopied ? i18n.t('blog.content.linkCopied') : i18n.t('blog.content.share') }}
                  </span>
                </button>

                <!-- Typography. A popover rather than a settings page: it is adjusted while
                     reading, and the effect has to be visible as it changes. -->
                <div class="reader-settings" (keydown.escape)="closeReaderPanel(true)">
                  <button class="meta-action" type="button" (click)="toggleReaderPanel($event)"
                          #readerToggle
                          [attr.aria-controls]="readerPanelOpen ? 'reader-panel' : null"
                          [attr.aria-expanded]="readerPanelOpen"
                          [title]="i18n.t('blog.content.readerSettings')">
                    <i class="fas fa-text-height" aria-hidden="true"></i>
                    <span class="meta-action-label">{{ i18n.t('blog.content.readerSettings') }}</span>
                  </button>

                  <div class="reader-panel" id="reader-panel" *ngIf="readerPanelOpen"
                       role="group" [attr.aria-label]="i18n.t('blog.content.readerSettings')"
                       (click)="$event.stopPropagation()">
                    <div class="reader-row">
                      <span class="reader-row-label">{{ i18n.t('blog.content.textSize') }}</span>
                      <div class="reader-stepper">
                        <button type="button" (click)="prefs.stepText(-1)"
                                [disabled]="prefs.textScale() === minTextScale"
                                [attr.aria-label]="i18n.t('blog.content.textSmaller')"><i class="fas fa-minus" aria-hidden="true"></i></button>
                        <span class="reader-value" aria-live="polite">{{ textScalePercent }}%</span>
                        <button type="button" (click)="prefs.stepText(1)"
                                [disabled]="prefs.textScale() === maxTextScale"
                                [attr.aria-label]="i18n.t('blog.content.textLarger')"><i class="fas fa-plus" aria-hidden="true"></i></button>
                      </div>
                    </div>

                    <div class="reader-row">
                      <span class="reader-row-label">{{ i18n.t('blog.content.lineWidth') }}</span>
                      <div class="reader-stepper">
                        <button type="button" (click)="prefs.stepMeasure(-1)"
                                [disabled]="prefs.measure() === minMeasure"
                                [attr.aria-label]="i18n.t('blog.content.widthNarrow')">
                          <i class="fas fa-compress" aria-hidden="true"></i>
                        </button>
                        <span class="reader-value" aria-live="polite">{{ prefs.measure() }}ch</span>
                        <button type="button" (click)="prefs.stepMeasure(1)"
                                [disabled]="prefs.measure() === maxMeasure"
                                [attr.aria-label]="i18n.t('blog.content.widthWide')">
                          <i class="fas fa-expand" aria-hidden="true"></i>
                        </button>
                      </div>
                    </div>

                    <button type="button" class="reader-reset" (click)="prefs.reset()"
                            [disabled]="!prefs.isCustomised()">
                      <i class="fas fa-rotate-left" aria-hidden="true"></i>
                      {{ i18n.t('blog.content.resetSettings') }}
                    </button>
                  </div>
                </div>

                <button class="meta-action" type="button" (click)="print()"
                        [title]="i18n.t('blog.content.print')">
                  <i class="fas fa-print" aria-hidden="true"></i>
                  <span class="meta-action-label">{{ i18n.t('blog.content.print') }}</span>
                </button>
              </div>
            </div>

            <!-- Tags. Authored in the document's front matter; folder-derived when it has none. -->
            <div class="content-tags" *ngIf="tags.length" role="group" [attr.aria-label]="i18n.t('blog.tags.title')">
              <i class="fas fa-tags content-tags-icon" aria-hidden="true"></i>
              <a
                *ngFor="let tag of tags"
                class="tag-chip"
                [routerLink]="['/tags']"
                [queryParams]="{ tag: tag.slug }"
              >{{ tag.label }}</a>
            </div>

            <!--
              Print-only masthead. On paper there is no navbar, no breadcrumb and no address bar,
              so the sheet has to say for itself what it is and where it came from.
            -->
            <div class="print-only print-masthead">
              <div class="print-title" *ngIf="!hasOwnHeading">{{ docTitle || fileName }}</div>
              <div class="print-source">{{ sourceUrl }}</div>
            </div>

            <div class="markdown-body" #contentDiv>
              <markdown
                [data]="content"
                [mermaid]="mermaidReady"
                [mermaidOptions]="mermaidOptions"
                (ready)="onMarkdownReady()"
              ></markdown>
            </div>
          </div>

          <!--
            Sequential navigation. The section rail carries the same links, but only appears at
            >=1600px — below that there was no way from the end of one chapter to the next short of
            going back to the folder listing.
          -->
          <nav class="doc-pager no-print" *ngIf="previousDoc || nextDoc"
               [attr.aria-label]="i18n.t('blog.content.inThisFolder')">
            <a
              class="pager-link pager-prev"
              *ngIf="previousDoc"
              [routerLink]="['/file']"
              [queryParams]="{ path: previousDoc.path }"
            >
              <span class="pager-dir"><i class="fas fa-arrow-left" aria-hidden="true"></i>{{ i18n.t('blog.content.previous') }}</span>
              <span class="pager-title">{{ docLabel(previousDoc) }}</span>
            </a>
            <!-- Placeholder so "next" stays on the right when there is no "previous". -->
            <span class="pager-spacer" *ngIf="!previousDoc" aria-hidden="true"></span>

            <a
              class="pager-link pager-next"
              *ngIf="nextDoc"
              [routerLink]="['/file']"
              [queryParams]="{ path: nextDoc.path }"
            >
              <span class="pager-dir">{{ i18n.t('blog.content.next') }}<i class="fas fa-arrow-right" aria-hidden="true"></i></span>
              <span class="pager-title">{{ docLabel(nextDoc) }}</span>
            </a>
          </nav>

          <!-- Related reading, by shared tags. Absent for an untagged document rather than
               falling back to "anything in the same folder", which the pager already covers. -->
          <section class="related no-print" *ngIf="related.length" [appReveal]="0">
            <h2 class="related-heading">
              <i class="fas fa-diagram-project" aria-hidden="true"></i>{{ i18n.t('blog.content.related') }}
            </h2>
            <div class="related-grid">
              <a
                class="related-card"
                *ngFor="let doc of related; let i = index"
                [appReveal]="i * 40"
                [routerLink]="['/file']"
                [queryParams]="{ path: doc.path }"
              >
                <span class="related-title">{{ docLabel(doc) }}</span>
                <span class="related-summary" *ngIf="doc.summary">{{ doc.summary }}</span>
                <span class="related-tags" *ngIf="doc.tags?.length">
                  <span class="tag-chip tag-chip-sm" *ngFor="let tag of (doc.tags || []).slice(0, 3)">{{ tag }}</span>
                </span>
              </a>
            </div>
          </section>

          @defer (on viewport) {
            <app-comments [path]="currentPath"></app-comments>
          } @placeholder {
            <app-loading-state variant="rows" [count]="2" />
          }
        </div>
      </div>
    </div>
  `
})
export class ContentViewComponent implements OnInit, OnDestroy {
  @ViewChild('contentDiv') contentDiv?: ElementRef<HTMLElement>;

  content = '';
  loading = true;
  /** Translation key of the load failure, or '' — translated in the template so it follows a switch. */
  error = '';
  fileName = '';
  docTitle = '';
  updated = '';
  /** True once the rendered markdown is found to carry its own `<h1>`; the print masthead
      then prints only the source URL instead of repeating the title straight above it. */
  hasOwnHeading = false;
  wordCount = 0;
  readingTime = 0;
  /** Read count for this document, or null while unknown / when the API is unreachable. */
  views: number | null = null;
  tags: TagChip[] = [];
  breadcrumbs: BreadcrumbItem[] = [];
  toc: TocItem[] = [];
  activeTocId = '';
  tocOpen = false;
  currentPath = '';

  /** Documents in the same folder, for the section rail and the prev/next pager. */
  siblings: FileNode[] = [];
  folderName = '';

  /** Neighbours in the folder's own order, or null at either end of the sequence. */
  previousDoc: FileNode | null = null;
  nextDoc: FileNode | null = null;

  /** Documents sharing tags with this one. Empty for an untagged document. */
  related: FileNode[] = [];

  /** True for two seconds after a successful share, so the button can confirm itself. */
  linkCopied = false;
  readerPanelOpen = false;
  /** Text for the page's polite live region; cleared after each message so a repeat is re-read. */
  announcement = '';
  private announceTimer?: ReturnType<typeof setTimeout>;

  @ViewChild('readerToggle') readerToggle?: ElementRef<HTMLButtonElement>;

  readonly minTextScale = TEXT_SCALES[0];
  readonly maxTextScale = TEXT_SCALES[TEXT_SCALES.length - 1];
  readonly minMeasure = MEASURE_STEPS[0];
  readonly maxMeasure = MEASURE_STEPS[MEASURE_STEPS.length - 1];

  /** The navigation tree, once it arrives; the source for the rail and the metadata fallback. */
  private structure: FileNode[] = [];

  /** Only true once the Mermaid bundle is on the page for a document that needs it. */
  mermaidReady = false;
  mermaidOptions: MermaidAPI.MermaidConfig = {
    startOnLoad: false,          // ngx-markdown calls mermaid.run() itself
    securityLevel: 'strict',     // no raw HTML / click handlers inside diagrams
    theme: 'default',
    fontFamily: 'inherit',
    // Required when a page holds more than one diagram. With random ids mermaid falls back to
    // Date.now(), so every diagram rendered in the same millisecond gets the SAME svg id — and
    // since each svg carries an id-scoped <style> plus url(#id) arrow markers, diagram #1 then
    // styles all the others. A deterministic generator increments instead, keeping ids unique.
    deterministicIds: true,
  };

  private readonly pageStats = inject(PageStatsService);
  private readonly mermaidLoader = inject(MermaidLoaderService);
  private readonly themeService = inject(ThemeService);
  readonly i18n = inject(I18nService);
  readonly library = inject(LibraryService);
  readonly prefs = inject(ReaderPrefsService);

  /** The reader's text size as a percentage, for the stepper's readout. */
  get textScalePercent(): number {
    return Math.round(this.prefs.textScale() * 100);
  }

  /** Diagrams bake their colours in at render time, so re-render them when the theme flips. */
  private readonly themeEffect = effect(() => {
    const dark = this.themeService.theme() === 'dark';
    this.mermaidOptions = { ...this.mermaidOptions, theme: dark ? 'dark' : 'default' };

    const markdown = this.content;
    if (!this.mermaidReady || !markdown) return;
    this.content = '';
    this.cdr.markForCheck();
    setTimeout(() => {
      this.content = markdown;
      this.cdr.markForCheck();
    });
  });

  /**
   * The heading anchors and code-block buttons are built with the DOM API after the markdown
   * renders, so Angular's bindings never see them. Re-label them whenever the language (or its
   * catalogue) changes; `t()` reads both signals, which is what subscribes this effect to them.
   */
  private readonly localeEffect = effect(() => {
    this.i18n.t('blog.content.copy');
    untracked(() => this.relabelInjectedControls());
  });

  private destroy$ = new Subject<void>();
  /** Fires from the error state's retry button; re-runs the load for the current route. */
  private readonly retry$ = new Subject<void>();
  /** Set by retry() so the re-run load does not record a second page view. */
  private retrying = false;
  private scrollHandler = () => {
    this.updateActiveToc();
    this.cdr.markForCheck();
  };

  constructor(
    private route: ActivatedRoute,
    private contentService: ContentService,
    private cdr: ChangeDetectorRef
  ) {}

  /** The document's own URL, printed on paper where the address bar is not there to show it. */
  get sourceUrl(): string {
    return `${location.origin}${location.pathname}#/file?path=${encodeURIComponent(this.currentPath)}`;
  }

  ngOnInit(): void {
    window.addEventListener('scroll', this.scrollHandler, { passive: true });

    // The navigation tree also carries each document's tags and title, so it doubles as the
    // fallback for a file whose front matter was never written, and as the source for the rail.
    this.contentService.getStructure()
      .pipe(takeUntil(this.destroy$))
      .subscribe(nodes => {
        this.structure = nodes;
        this.applyStructureMetadata();
        this.cdr.markForCheck();
      });

    combineLatest([this.route.queryParams, this.retry$.pipe(startWith(undefined))]).pipe(
      takeUntil(this.destroy$),
      switchMap(([params]) => {
        // `path` comes from the query string, so it is a trust boundary: without this check a
        // crafted link (`?path=https://evil.example/pwn.md`) would have the blog fetch and render
        // someone else's markdown inside its own chrome. Same predicate as the API's ContentPath.
        const path = normalizeContentPath(params['path']);
        if (!path) {
          this.resetDocumentState();
          this.error = 'blog.content.loadFailed';
          this.loading = false;
          this.cdr.markForCheck();
          return EMPTY;
        }
        this.loading = true;
        this.resetDocumentState();
        // A retry is the same visit, not a second page view.
        if (!this.retrying) this.trackView(path);
        this.retrying = false;
        this.currentPath = path;
        this.buildBreadcrumbs(path);
        this.fileName = path.split('/').pop() || path;
        this.applyStructureMetadata();
        // Recorded now, with whatever title is available, so "continue reading" is right even if
        // the reader leaves before the document finishes rendering. The <h1> refines it below.
        this.library.recordRead(path, this.displayTitle());
        window.scrollTo({ top: 0, behavior: 'instant' });
        this.cdr.markForCheck();
        // Caught per request: an error reaching the outer subscribe would complete the whole
        // route subscription, and every later navigation to another document would do nothing.
        return this.contentService.getFile(path).pipe(
          catchError(() => {
            this.error = 'blog.content.loadFailed';
            this.loading = false;
            this.cdr.markForCheck();
            return EMPTY;
          })
        );
      })
    ).subscribe({
      next: (text) => {
        // The front matter is metadata, not prose: read it, then take it off the top so the
        // reader never sees the raw `---` fence.
        const front = this.contentService.parseFrontMatter(text);
        const body = this.contentService.stripFrontMatter(text);

        if (front.title) this.docTitle = front.title;
        if (front.updated) this.updated = front.updated;
        if (front.tags.length) this.tags = front.tags.map(tag => this.toChip(tag));

        // Images first, then document links — relative hrefs would otherwise resolve against the
        // site root (hash routing) and fall through 404.html back to the home page.
        const withImages = this.contentService.rewriteImagePaths(body, this.currentPath);
        const rewritten = this.contentService.rewriteDocumentLinks(withImages, this.currentPath);
        this.wordCount = rewritten.split(/\s+/).filter(Boolean).length;
        this.readingTime = Math.ceil(this.wordCount / 200);

        if (!MermaidLoaderService.hasDiagram(rewritten)) {
          this.mermaidReady = false;
          this.show(rewritten);
          return;
        }

        // Hold the markdown back until the global `mermaid` object exists, otherwise
        // ngx-markdown renders the fence once as plain text and never revisits it.
        this.mermaidLoader.load().then(ok => {
          this.mermaidReady = ok;
          this.show(rewritten);
        });
      },
      error: () => {
        this.error = 'blog.content.loadFailed';
        this.loading = false;
        this.cdr.markForCheck();
      }
    });
  }


  /** Re-fetch the current document after a failed load. getFile() drops a failed request from its
      cache, so this is a real second attempt rather than a replay of the error. */
  retry(): void {
    this.retrying = true;
    this.retry$.next();
  }

  /** Put `message` in the live region, then clear it so the same message can be announced again. */
  private announce(message: string): void {
    clearTimeout(this.announceTimer);
    this.announcement = message;
    this.cdr.markForCheck();
    this.announceTimer = setTimeout(() => {
      this.announcement = '';
      this.cdr.markForCheck();
    }, 3000);
  }

  /** Clear everything that belongs to the previously rendered document. */
  private resetDocumentState(): void {
    this.error = '';
    this.content = '';
    this.toc = [];
    this.tags = [];
    this.docTitle = '';
    this.updated = '';
    this.hasOwnHeading = false;
    this.views = null;
    this.tocOpen = false;
    this.currentPath = '';
    this.fileName = '';
    this.breadcrumbs = [];
    this.previousDoc = null;
    this.nextDoc = null;
    this.related = [];
    this.linkCopied = false;
    this.readerPanelOpen = false;
  }
  /**
   * Count this read and show the running total. The server decides whether it counts — a refresh by
   * the same reader inside the de-duplication window does not — so this fires on every navigation.
   */
  private trackView(path: string): void {
    if (!path) return;
    this.pageStats.track(path).subscribe(stat => {
      if (!stat || stat.path !== this.currentPath) return;
      this.views = stat.views;
      this.cdr.markForCheck();
    });
  }

  /** Hand the sheet to the browser. Everything print-specific is done in CSS, not by cloning DOM. */
  print(): void {
    window.print();
  }

  /** Save or unsave this document. The stored title is whatever the reader can see right now. */
  toggleBookmark(): void {
    if (!this.currentPath) return;
    this.library.toggleBookmark(this.currentPath, this.displayTitle());
    this.announce(this.library.isBookmarked(this.currentPath)
      ? this.i18n.t('blog.bookmarks.saved')
      : this.i18n.t('blog.bookmarks.removed'));
    this.cdr.markForCheck();
  }

  /**
   * Share the document. The native share sheet where the browser has one (phones, and Safari), the
   * clipboard everywhere else. Both paths are permission-gated and both can be declined, so a
   * failure is silent rather than an error the reader can do nothing about.
   */
  share(): void {
    const url = this.sourceUrl;
    const title = this.displayTitle();

    const nav = navigator as Navigator & { share?: (data: ShareData) => Promise<void> };
    if (typeof nav.share === 'function') {
      nav.share({ title, url }).catch(() => this.copyLink(url));
      return;
    }
    this.copyLink(url);
  }

  private copyLink(url: string): void {
    if (!window.isSecureContext || !navigator.clipboard) return;
    navigator.clipboard.writeText(url).then(() => {
      this.linkCopied = true;
      this.announce(this.i18n.t('blog.content.linkCopied'));
      this.cdr.markForCheck();
      setTimeout(() => {
        this.linkCopied = false;
        this.cdr.markForCheck();
      }, 2000);
    }).catch(() => {
      // Clipboard permission denied. The address bar still holds the link.
    });
  }

  toggleReaderPanel(e: Event): void {
    e.stopPropagation();
    this.readerPanelOpen = !this.readerPanelOpen;
    this.cdr.markForCheck();
  }

  /**
   * Any click outside the popover closes it — it is a transient control, not a mode. Escape
   * closes it too, and then hands focus back to the toggle so the keyboard user is not dropped at
   * the top of the document.
   */
  @HostListener('document:click')
  closeReaderPanel(restoreFocus = false): void {
    if (!this.readerPanelOpen) return;
    this.readerPanelOpen = false;
    this.cdr.markForCheck();
    if (restoreFocus) this.readerToggle?.nativeElement.focus();
  }

  /** The best title available right now: front matter, then the rendered `<h1>`, then the filename. */
  private displayTitle(): string {
    return this.docTitle || parseDocName(this.fileName).title || this.fileName;
  }

  /** The rail shows titles, falling back to the filename-derived label for untitled documents. */
  docLabel(node: FileNode): string {
    return node.title || parseDocName(node.name).title;
  }

  /**
   * Fill in whatever the downloaded file has not supplied: sibling documents for the rail, plus
   * tags and a title for a document with no front matter. Runs on both the route change and the
   * structure arriving, because either can land first.
   */
  private applyStructureMetadata(): void {
    if (!this.structure.length || !this.currentPath) return;

    const slash = this.currentPath.lastIndexOf('/');
    const folderPath = slash > 0 ? this.currentPath.slice(0, slash) : '';
    const folder = folderPath
      ? this.contentService.findNodeByPath(folderPath, this.structure)
      : null;

    this.folderName = folder?.name ?? folderPath.split('/').pop() ?? '';
    this.siblings = (folder?.children ?? []).filter(child => !child.isDirectory);

    // The pager walks the folder in the order the tree gives, which is the order the generator
    // emitted — i.e. filename order, so a numbered series reads as a sequence.
    const position = this.siblings.findIndex(doc => doc.path === this.currentPath);
    this.previousDoc = position > 0 ? this.siblings[position - 1] : null;
    this.nextDoc =
      position >= 0 && position < this.siblings.length - 1 ? this.siblings[position + 1] : null;

    this.related = this.contentService.relatedDocuments(this.currentPath, this.structure, 4);

    const node = this.contentService.findNodeByPath(this.currentPath, this.structure);
    if (!node) return;
    if (!this.docTitle && node.title) this.docTitle = node.title;
    if (!this.updated && node.updated) this.updated = node.updated;
    if (!this.tags.length && node.tags?.length) {
      this.tags = node.tags.map(tag => this.toChip(tag));
    }
  }

  private toChip(label: string): TagChip {
    return { label, slug: ContentService.tagSlug(label) };
  }

  private show(markdown: string): void {
    this.content = markdown;
    this.loading = false;
    this.cdr.markForCheck();
  }

  onMarkdownReady(): void {
    // Use a single rAF to avoid running in the CD cycle
    requestAnimationFrame(() => {
      this.processCodeBlocks();
      this.buildToc();       // assigns heading ids — must run before processLinks()
      this.addHeadingAnchors();
      this.processLinks();
      this.processMedia();
      this.makeScrollRegionsFocusable();
      this.useHeadingAsBreadcrumbLabel();
      this.cdr.markForCheck();
    });
  }

  private processMedia(): void {
    const el = this.contentDiv?.nativeElement;
    if (!el) return;
    el.querySelectorAll('img').forEach((img: HTMLImageElement) => {
      if (!img.getAttribute('loading')) img.loading = 'lazy';
      if (!img.getAttribute('decoding')) img.decoding = 'async';
    });
  }

  scrollToHeading(e: Event, id: string): void {
    e.preventDefault();
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  private updateActiveToc(): void {
    if (!this.toc.length) return;
    const headings = this.contentDiv?.nativeElement.querySelectorAll('h1,h2,h3') ?? [];
    let active = '';
    headings.forEach((h: Element) => {
      if (h.getBoundingClientRect().top <= 120) active = h.id;
    });
    if (active !== this.activeTocId) {
      this.activeTocId = active;
    }
  }

  private buildToc(): void {
    const el = this.contentDiv?.nativeElement;
    if (!el) return;
    const headings = el.querySelectorAll('h1,h2,h3');
    this.toc = Array.from(headings).map((h: Element) => {
      const level = parseInt(h.tagName[1], 10);
      const text = (h as HTMLElement).innerText.trim();
      let id = h.id;
      if (!id) {
        id = text.toLowerCase().replace(/[^\w\s-]/g, '').replace(/\s+/g, '-');
        h.id = id;
      }
      return { level, text, id };
    });
  }

  /**
   * Replace the final breadcrumb (a filename) with the document's own `<h1>`. A reader recognises
   * "01 — .NET Platform, CLR & Compilation" far quicker than "01-dotnet-platform-and-clr.md".
   */
  private useHeadingAsBreadcrumbLabel(): void {
    const heading = this.contentDiv?.nativeElement.querySelector('h1');
    const title = heading?.textContent?.trim();
    this.hasOwnHeading = !!title;
    if (!title || !this.breadcrumbs.length) return;

    if (!this.docTitle) this.docTitle = title;
    // The history entry was written before the markdown rendered, so it still holds the
    // filename-derived label; replace it with the document's real heading.
    this.library.refreshTitle(this.currentPath, title);

    const last = this.breadcrumbs[this.breadcrumbs.length - 1];
    this.breadcrumbs = [...this.breadcrumbs.slice(0, -1), { ...last, label: title, exact: true }];
  }

  /**
   * Make links inside the rendered markdown behave.
   *
   * - **In-page anchors** (`[text](#some-heading)`): a bare `#…` href would overwrite the whole
   *   location hash, and under hash routing that *is* the route — so the reader gets bounced to the
   *   home page. Scroll manually instead and leave the route alone.
   * - **External links** open in a new tab, with `rel="noopener noreferrer"` so the opened page
   *   cannot reach back into this one.
   *
   * Document links (`…/other.md`) are already rewritten to `#/file?path=…` before render.
   */
  private processLinks(): void {
    const el = this.contentDiv?.nativeElement;
    if (!el) return;

    el.querySelectorAll('a[href]').forEach((node: Element) => {
      const anchor = node as HTMLAnchorElement;
      if (anchor.dataset['linkReady']) return;
      anchor.dataset['linkReady'] = 'true';

      const href = anchor.getAttribute('href') ?? '';

      // Router links produced by rewriteDocumentLinks — leave them to the router.
      if (href.startsWith('#/')) return;

      if (href.startsWith('#')) {
        anchor.classList.add('anchor-link');
        anchor.addEventListener('click', event => {
          event.preventDefault();
          this.scrollToAnchor(decodeURIComponent(href.slice(1)));
        });
        return;
      }

      if (/^https?:\/\//i.test(href)) {
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
        anchor.classList.add('external-link');
      }
    });
  }

  /** Scroll to a heading by id, falling back to a case-insensitive slug match on its text. */
  private scrollToAnchor(id: string): void {
    const root = this.contentDiv?.nativeElement;
    if (!root) return;

    // Compare ids in JS rather than via a selector: heading ids are slugs that routinely start
    // with a digit ("1-introduction"), which is not a valid CSS identifier.
    let target: HTMLElement | null =
      Array.from(root.querySelectorAll<HTMLElement>('[id]')).find(node => node.id === id) ?? null;

    if (!target) {
      // GitHub and buildToc() can slugify a heading slightly differently (punctuation, casing),
      // so match on the normalised text as a second attempt.
      const wanted = id.toLowerCase();
      const match = Array.from(root.querySelectorAll<HTMLElement>('h1,h2,h3,h4'))
        .find(h => h.id.toLowerCase() === wanted || this.slugify(h.innerText) === wanted);
      target = match ?? null;
    }

    target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  private slugify(text: string): string {
    return text.trim().toLowerCase().replace(/[^\w\s-]/g, '').replace(/\s+/g, '-');
  }

  /**
   * Give every heading a link to itself.
   *
   * Deep-linking into a long article is the normal way one gets shared — "see the section on
   * cancellation" — and until now the only way to get that URL was to open the contents rail and
   * copy from the address bar afterwards. Runs after {@link buildToc}, which is what assigns the
   * ids these anchors point at.
   */
  private addHeadingAnchors(): void {
    const el = this.contentDiv?.nativeElement;
    if (!el) return;

    el.querySelectorAll<HTMLElement>('h2[id], h3[id]').forEach(heading => {
      if (heading.querySelector('.heading-anchor')) return;

      const anchor = document.createElement('a');
      anchor.className = 'heading-anchor no-print';
      anchor.href = `${this.sourceUrl}#${heading.id}`;
      anchor.textContent = '#';
      anchor.setAttribute('aria-label', this.i18n.t('blog.content.copyHeadingLink'));
      anchor.title = this.i18n.t('blog.content.copyHeadingLink');

      anchor.addEventListener('click', event => {
        event.preventDefault();
        // Scroll rather than let the href run: under hash routing an `#…` href replaces the route.
        heading.scrollIntoView({ behavior: 'smooth', block: 'start' });
        this.copyLink(anchor.href);
      });

      heading.appendChild(anchor);
    });
  }

  private processCodeBlocks(): void {
    const el = this.contentDiv?.nativeElement;
    if (!el) return;
    el.querySelectorAll('pre').forEach((pre: HTMLElement) => {
      if (pre.parentElement?.classList.contains('code-block-wrapper')) return;
      const wrapper = document.createElement('div');
      wrapper.className = 'code-block-wrapper';
      const actions = document.createElement('div');
      actions.className = 'code-actions no-print';

      // Name the language in the block's header bar. marked emits it as a `language-xxx` class on
      // the <code>; textContent only, so nothing from the document is ever parsed as markup.
      const language = this.codeLanguage(pre);
      if (language) {
        const label = document.createElement('span');
        label.className = 'code-lang';
        label.textContent = language;
        actions.appendChild(label);
      }

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'copy-btn';
      copyBtn.title = this.i18n.t('blog.content.copyCode');
      this.setCopyBtnState(copyBtn, 'idle');
      copyBtn.addEventListener('click', () => {
        if (!window.isSecureContext || !navigator.clipboard) {
          this.setCopyBtnState(copyBtn, 'error');
          setTimeout(() => this.setCopyBtnState(copyBtn, 'idle'), 2000);
          return;
        }
        navigator.clipboard.writeText(pre.innerText).then(() => {
          this.setCopyBtnState(copyBtn, 'success');
          this.announce(this.i18n.t('blog.content.copied'));
          setTimeout(() => this.setCopyBtnState(copyBtn, 'idle'), 2000);
        }).catch(() => {
          this.setCopyBtnState(copyBtn, 'error');
          setTimeout(() => this.setCopyBtnState(copyBtn, 'idle'), 2000);
        });
      });
      actions.appendChild(copyBtn);
      pre.parentNode?.insertBefore(wrapper, pre);
      wrapper.appendChild(actions);
      wrapper.appendChild(pre);
      if (language) pre.dataset['codeLanguage'] = language;
    });
  }

  /** `csharp` from `<code class="language-csharp">`, or '' for an untagged fence / mermaid. */
  private codeLanguage(pre: HTMLElement): string {
    const source = pre.querySelector('code') ?? pre;
    const match = Array.from(source.classList)
      .map(name => /^language-([\w#+.-]+)$/.exec(name)?.[1] ?? '')
      .find(Boolean);
    return match && match !== 'none' ? match : '';
  }

  /**
   * A code block or table wider than the column scrolls sideways, which a mouse or touch user can
   * do and a keyboard user cannot — unless the region can take focus. Only the ones that actually
   * overflow get a tab stop, so a page of short snippets does not become a page of tab stops.
   */
  private makeScrollRegionsFocusable(): void {
    const el = this.contentDiv?.nativeElement;
    if (!el) return;
    el.querySelectorAll<HTMLElement>('pre, table').forEach(region => {
      if (region.scrollWidth > region.clientWidth + 1) {
        region.tabIndex = 0;
        region.classList.add('scroll-region');
        // A focusable <pre> has no role of its own, so name it as a region ("csharp code") for
        // the screen reader that lands on it; a <table> already announces itself.
        const language = region.dataset['codeLanguage'];
        if (region.tagName === 'PRE' && language) {
          region.setAttribute('role', 'region');
          region.setAttribute('aria-label', this.i18n.t('blog.content.codeLanguage', { language }));
        }
      }
    });
  }

  /** Applies the active language to every control {@link addHeadingAnchors} and friends injected. */
  private relabelInjectedControls(): void {
    const el = this.contentDiv?.nativeElement;
    if (!el) return;
    const anchorLabel = this.i18n.t('blog.content.copyHeadingLink');
    el.querySelectorAll<HTMLAnchorElement>('.heading-anchor').forEach(anchor => {
      anchor.setAttribute('aria-label', anchorLabel);
      anchor.title = anchorLabel;
    });
    el.querySelectorAll<HTMLButtonElement>('.copy-btn').forEach(btn => {
      btn.title = this.i18n.t('blog.content.copyCode');
      const state = btn.dataset['state'];
      this.setCopyBtnState(btn, state === 'success' || state === 'error' ? state : 'idle');
    });
    el.querySelectorAll<HTMLElement>('pre[role="region"]').forEach(region => {
      const language = region.dataset['codeLanguage'];
      if (language) region.setAttribute('aria-label', this.i18n.t('blog.content.codeLanguage', { language }));
    });
  }

  private setCopyBtnState(btn: HTMLButtonElement, state: 'idle' | 'success' | 'error'): void {
    btn.dataset['state'] = state;
    const icon = document.createElement('i');
    icon.className =
      state === 'idle' ? 'fas fa-copy' :
      state === 'success' ? 'fas fa-check' : 'fas fa-times';
    const text = document.createTextNode(
      state === 'idle' ? ` ${this.i18n.t('blog.content.copy')}` :
      state === 'success' ? ` ${this.i18n.t('blog.content.copied')}` :
      ` ${this.i18n.t('blog.content.copyFailed')}`
    );
    btn.replaceChildren(icon, text);
  }

  private buildBreadcrumbs(path: string): void {
    const parts = path.split('/').filter(Boolean);
    this.breadcrumbs = parts.map((p, i) => ({
      label: p,
      // Ancestors link to their folder view; the last crumb is this document itself.
      path: parts.slice(0, i + 1).join('/'),
      isFile: i === parts.length - 1
    }));
  }

  ngOnDestroy(): void {
    clearTimeout(this.announceTimer);
    window.removeEventListener('scroll', this.scrollHandler);
    this.destroy$.next();
    this.destroy$.complete();
  }
}
