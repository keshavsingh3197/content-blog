# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

`AGENTS.md` is this repo's own agent brief (commands, private-package token, deploy, route quirks) —
read it too; this file covers the architecture that only becomes visible after reading several files
at once, and the places the prose docs are wrong.

## Two deployables, one Angular project

| Part | Source | Ships to |
| --- | --- | --- |
| Public blog | `ng-src/` + markdown in `src/` + generated `structure.json` | GitHub Pages (`dist/browser`) |
| Admin console | `ng-src/app/admin/**` (lazy `/admin` route of the *same* app) | same Pages bundle |
| Blog Admin API | `server/Blog.Admin.Api` (net10.0 + MongoDB) | Render (Docker, `server/Dockerfile`) |

`code/` is unrelated teaching sample code for the C# articles. `content-blog.sln` contains **only**
`code/SV.OOP.App` and `code/SV.Learning.Core` — the API is *not* in the solution, so always build it
by project path.

## Commands

```bash
npm ci --legacy-peer-deps    # what CI uses; needs PACKAGES_READ_TOKEN (see AGENTS.md)
npm start                    # ng serve → http://localhost:4200
npm run build                # ng build --base-href / → dist/

python generate_structure.py           # regenerate structure.json (also --watch)

cd server/Blog.Admin.Api && dotnet run # → :5080, /swagger in Development
dotnet build server/Blog.Admin.Api/Blog.Admin.Api.csproj
dotnet build content-blog.sln          # only the code/ samples
```

There is **no lint/typecheck script and no Angular test runner** — `ng build` (strict templates +
`strict` TS) and `dotnet build` are the main verification. The one exception is `npm test`: plain
`node --test` over `ng-src/**/*.test.ts` (Node's native type stripping, no test dependency), which
covers the framework-free language modules in `core/i18n/`. CI runs both (the `api` job
was added for the second one). In this WSL shell `node` is
not runnable (only the Windows npm shims), so frontend changes usually have to be verified by
reading, or by asking the user to run the build.

## Two content stores that never meet

This is the biggest source of confusion. The public site is 100% static: `ContentService` fetches
`structure.json` and then the raw `src/**/*.md` file (copied verbatim as a build asset by
`angular.json`). The admin console's Content pages write `ContentTopic` documents into **MongoDB**
via `/api/content`, and nothing syncs those back into `src/` or `structure.json`.

So: to change what readers see, edit markdown under `src/` and re-run `generate_structure.py`
(committing the regenerated `structure.json` — CI regenerates it too, so drift shows up as a diff).
Editing content in the admin UI does not publish anything to the site.

`generate_structure.py` also lifts optional YAML front matter (`title`, `summary`, `tags`,
`updated`) into `structure.json`; with no `tags`, the containing folder names become the tags. It
hand-rolls the front-matter parse on purpose (no YAML dep, must run from a bare checkout) and never
raises — a malformed block is silently skipped rather than breaking navigation.

## The API is a resource server, not an identity provider

There is deliberately no auth controller, no user store and no token minting here.
`admin.keshavsingh.in` / `id.keshavsingh.in` is the only token issuer for the family of apps:

- `AuthService` calls `POST {IDP}/api/sso/session` with `withCredentials` to trade the
  `.keshavsingh.in` HttpOnly SSO cookie for a short-lived access token held **in memory only**;
  `authInterceptor` attaches it to `API_BASE`/`IDP_BASE` requests and retries once on a 401.
- `Program.cs` only *validates* HS256 tokens (`ValidIssuer`/`ValidAudience` from `Jwt:*`,
  `MapInboundClaims = false`, `RoleClaimType = "role"`). `Jwt:SigningKey` must be byte-identical to
  the IdP's, and the app **throws at startup** if it is unset rather than defaulting.
- Users/roles/2FA/password are managed at the IdP, not here — the local `users` collection,
  `UsersController`, the auth-engine wiring and the OTP senders were all deleted (see
  `docs/code_review.md` § H-2). The role names (`Admin`/`Editor`/`Viewer`, from `KeshavSingh.Core`)
  are a shared contract — renaming one silently breaks cross-app authorization.
- `Program.cs`'s service registrations are correspondingly short: `MongoContext` and
  `VisitorKeyService`. If you find yourself adding a password hasher or a token service here, the
  feature belongs at the IdP.

The three runtime bases are `InjectionToken`s in `ng-src/app/core/api.config.ts`
(`API_BASE`, `IDP_BASE`, `ADMIN_APP_URL`), defaulted from `window.__*__` globals hardcoded in
`ng-src/index.html`. They used to live under `admin/`, which meant public-site services imported
across a feature boundary to reach them; `api.config.ts`, `AuthService`, `authInterceptor` and the
identity types are all in `core/` now, so nothing outside `admin/` imports from it.

`Content/ContentPath` is the one predicate that decides whether a caller-supplied string names a
document, and `ng-src/app/core/content-path.ts` is its client-side mirror — keep the two
equivalent, since a path that passes one and fails the other is a bug in whichever direction.

## Branding, copy and config are database values

`RuntimeConfigService` and `I18nService` wrap `@keshavsingh3197/web-config` and pull the runtime
config (`GET {IDP}/api/config`) and translation bundles (`/api/i18n/bundle/{locale}`) from the IdP at
load. Titles, links, topic cards, feature flags and every user-facing string are admin-editable DB
rows, so **don't hardcode display text or URLs** — add a config/i18n key and read it through the
accessors (which handle the not-yet-loaded case; nothing throws, the `fallback` argument is only
what to paint before the API answers).

**Languages: `hi` and `en` only.** `I18nService` resolves the language itself, synchronously, before
any request (`core/i18n/locale-resolution.ts`, mirrored by a pre-boot script in `index.html`): the
shared `ks_lang` cookie → the legacy `localStorage` key (`i18n.persistkey`, default `ks_locale`) →
`navigator.languages` → the configured default → `en`. A pick writes the cookie (`Domain=.keshavsingh.in`
only on that domain) and the legacy key, so it follows the visitor to every keshavsingh.in app. It is
handed to the package through a custom `LocaleStorage` — the package itself is unchanged — because
the package only consulted the browser once its manifest had loaded.

`I18nService.t()` resolves **catalogue → the active language's table in
`core/i18n/fallback-strings.ts` → the key itself**. The package's own `t()` renders a missing key
*as the key*; and the IdP fills a language's untranslated keys from its fallback language, so a
Hindi bundle hands back English sentences. So the catalogue wins only when its text is in the
active language's script (`matchesScript`): a Hindi entry with no Devanagari, or an English entry
with some, is treated as a gap and the built-in text for that language is used. **Add every key you
render to BOTH `FALLBACK_STRINGS_EN` and `FALLBACK_STRINGS_HI`** — `npm test` fails if the two
tables differ in keys or placeholders. Text is never stored translated: keep a key (toasts, load
errors, comment errors) and translate where it renders, so a language switch re-renders it. Dates
and numbers go through `i18n.formatDate` / `formatNumber` (`hi-IN` / `en-IN`), never the `date` pipe.
API errors carry a machine `code` (see `Program.cs`) that maps to `blog.errors.{code}`; the server's
English sentence is never shown. `has(key)` reports whether the catalogue itself defines a key.

## Anonymous surface on the API

Most endpoints are `[Authorize]` by default with role gates on top, but the public site calls a few
without a session: `GET /api/comments`, `POST /api/page-stats/view` + `GET /api/page-stats`,
`GET /api/media/{id}/raw`, `GET /api/links`. Those are the exposed edge:

- Caller-supplied content paths are a trust boundary — validate through
  `Content/ContentPath.TryNormalize` (anchored allowlist regex, length cap, explicit traversal
  reject). Never build a Mongo filter or echo a path that didn't pass it.
- Rate-limit policies live in `Program.cs`: `"comments"` partitions by `sub` for signed-in posts,
  `"page-views"` by IP. `ForwardedHeaders` runs first with `ForwardLimit = 1` so a client can't
  prepend fake hops to escape either.
- `VisitorKeyService` makes a keyed digest of IP + user agent so a reader counts once per page —
  it is a dedup key, not stored personal data. It reads `Connection.RemoteIpAddress` and must keep
  doing so: `X-Forwarded-For`'s left-most entry is client-supplied, and using it would let anyone
  mint a fresh visitor key per request and inflate view counts.

`Program.cs` is the whole composition root (options binding, CORS predicate allowlist for
`*.keshavsingh.in`, the `{id:objectid}` route constraint, error middleware that fails closed,
security headers, and the anonymous `/health` probe that pings Mongo). There are only three
settings — `Mongo:ConnectionString`, `Jwt:SigningKey`, `Encryption:DataKey` — plus `Media:*`; the
Mongo-backed settings singleton and its refresh service are gone.

## Where the Angular code lives

`ng-src/app/` is split by lifetime, not by file type:

| | |
| --- | --- |
| `core/` | app-wide singletons and contracts: `api.config.ts`, `content-path.ts`, `i18n/fallback-strings.ts`, the services, `authInterceptor`, identity types |
| `shared/` | used by two or more features (breadcrumb, translate pipe, `RevealDirective`) |
| `layout/` | the chrome `AppComponent` renders: navbar, footer, reading-progress, back-to-top, command palette |
| `features/` | one folder per routed view; a component used by exactly one feature lives *inside* it (`features/home/search/`, `features/content-view/comments/`) |
| `admin/` | the lazy `/admin` console |

Reader-local state (bookmarks, reading history, tree expansion, text size/measure, recent searches)
lives in `localStorage` behind root services — `LibraryService`, `ReaderPrefsService`,
`TreeStateService` — never on the server. The blog has no reader accounts, so the alternative to
browser storage is not "synced", it is "an identity system for a bookmark button". Every accessor
is wrapped in try/catch: these services are injected during bootstrap, and a browser that blocks
site data throws on `localStorage` itself, which would take the whole site down over a preference.

Search has exactly one implementation. `ContentService.searchDocuments` ranks the in-memory
`structure.json` (title-prefix > tag > filename > summary > path, AND across terms) and
`CommandPaletteComponent` is the only thing that renders it — reached from ⌘K/Ctrl+K, `/`, the
navbar button, and the home hero's `SearchLauncherComponent`, which is a styled button, not a
second search box.

Nothing outside `admin/` imports from `admin/`, and `core/` imports nothing from
`admin/` — that edge is what moved `api.config.ts` and `AuthService` into `core/`. Keep it that
way; the check is `grep -rn "admin/" ng-src/app --include='*.ts' | grep -v '^ng-src/app/admin/'`.

## Styles: partials, and who loads them

There is no CSS framework — Bootstrap was removed once it turned out only 8% of its selectors were
reachable from our markup and none of its JS was called at all. `ng-src/styles/_elements.scss`
(Reboot equivalents) and `_utilities.scss` (grid, spacing/flex/text utilities, and the alert, badge,
spinner and nav structure it used to supply) replace it, in the cascade position Bootstrap occupied.
`_utilities.scss` shrank again with the navbar rebuild: the collapse, the toggler, the dropdown
menus, `.navbar-expand-lg` and `.container-fluid` are gone, because `NavbarComponent` renders a
topic strip, viewport-anchored menus and a drawer, none of which reuse Bootstrap's shapes. The
file's rule stands — add a selector back only when markup needs it.

Shared component styles live in `_buttons.scss` (`.btn-solid`/`.btn-outline`, `.inline-filter`,
`.list-head`, `.empty-state`) and motion primitives in `_animations.scss` (`.reveal`, the route
enter, the shared keyframes). Article chrome — the meta-bar actions, the typography popover, the
prev/next pager, related reading, heading anchors — is `_reader.scss`.

Both entry sheets contain **only `@use` lines**. Sass emits each module in the order listed, so the
`@use` order *is* the cascade order — insert a new partial at its cascade position, don't append.

The admin console's CSS is deliberately **not** in `angular.json`. It rides
`AdminLayoutComponent` (`styleUrl: '../admin.scss'`, `ViewEncapsulation.None`) so it ships in the
lazy `/admin` chunk; page-only sheets ride their own page components the same way. It used to be
`@import`ed into the public `styles.scss`, which put the whole console theme in every reader's
bundle. That is why `anyComponentStyle` is 24/32kB rather than the 4/8kB default: the console theme
is one deliberate console-wide sheet, not a runaway component style.

## The shared UI kit

The admin list screens render through `<brand-data-table>` from `@keshavsingh3197/web-ui`. Two
things to know before touching them:

- The package paints itself from `--bg`, `--surface`, `--border`, `--brand`, `--brand-text`,
  `--text` and `--muted`, which our design system does not define.
  `admin/styles/_web-ui-bridge.scss` maps them onto our tokens, scoped to `.admin-shell`. An
  unmapped token does not throw — `var()` with no definition falls back to the property's initial
  value, so a missing entry shows up as an invisible control, not an error.
- `brand-data-table` uses emulated encapsulation and no `::ng-deep`, so its `th, td` and row
  hover/striping rules do **not** reach the `<tr>`/`<td>` a caller projects through
  `<ng-template>` — which is the usage its own docstring shows. `admin/styles/_tables.scss`
  restyles the projected cells from the admin theme, matched to the package's own values. Fix it in
  the package (`:host ::ng-deep`, or `ViewEncapsulation.None`) and that block can go.

Both admin lists filter **client-side** now. The API still accepts `q` / `path`, but
`brand-data-table` always renders its own search box and running both would put two search boxes
for the same thing on one screen.

## Traps

- **net10.0** is authoritative (`Blog.Admin.Api.csproj`, `server/Dockerfile` `sdk:10.0`). `readme.md`
  and `server/README.md` say ".NET 8" / "Angular 21" — stale. `@angular/core` is `^22.1.1`.
- `server/README.md` also documents an `AuthController`, `/auth/login`, `/auth/2fa/*` and admin
  Users/Security pages that **no longer exist in this repo** (identity moved to the IdP; `Seed:*` is
  gone, so there is no locally seeded admin). Check the source before believing it.
- Hash routing (`withHashLocation()`) everywhere, so Pages needs no rewrites; CI copies
  `index.html → 404.html`, and `deploy-static/admin/index.html` is a plain meta-refresh so the clean
  `/admin` URL bounces to `/#/admin/login`.
- Relative markdown links only work because `ContentService.rewriteDocumentLinks` rewrites them to
  `#/file?path=…` before render. A broken one now lands on `NotFoundComponent` (the `**` route),
  which says so and offers search — it used to `redirectTo: ''`, so a stale link dropped the reader
  on the home page with no sign anything had gone wrong. `404.html` is still the Pages-level
  fallback for a non-hash URL.
- Mermaid is injected on demand by `MermaidLoaderService` (not `angular.json > scripts`) to stay
  under the 2 MB initial budget, and `deterministicIds: true` is required or same-millisecond
  diagrams share an SVG id and restyle each other. Quote node labels, `<br/>` for breaks, no raw
  `<`/`>`/`&`.
- `provideMarkdown` is left at its default `SecurityContext.HTML` sanitization (DOMPurify) — keep it
  that way; the admin preview binds untrusted markdown through the same path.
- `.markdownlint.yaml` sets `MD024 siblings_only` for content prose.
- `ThemeService` is tri-state — `light` / `dark` / **`system`**, defaulting to `system`. `theme()` is
  the *resolved* palette and is what anything reacting to appearance must read (the Mermaid
  re-render does); `preference()` is what the reader picked. `index.html` carries a small pre-boot
  script that reproduces the same resolution order, because the service only runs after the bundle
  has been fetched and parsed — long enough for a dark-mode reader to get a full white flash.
  Both write `data-theme`, `color-scheme` and `<meta name="theme-color">`; keep the two in step.
- The csproj/tsconfig prefer **sibling checkouts** of the `KeshavSingh.*` / `@keshavsingh3197/*`
  repos over the published packages when they exist (`SkipPrivatePackages`, tsconfig `paths`
  fallback to `../KeshavSingh-Packages-Web/dist`); see the parent `/mnt/d/GITHUB/CLAUDE.md`.
- Render wipes `App_Data/media` on every deploy/restart unless a Disk is mounted at `/app/App_Data`.
- `docs/code_review.md` is a full review dated 2026-09-02. Its **Remediation status** table is the
  authoritative record of which findings have been fixed; the finding bodies below it are left as
  originally written, so read the table first.
- Entity routes use the `{id:objectid}` constraint (`Routing/ObjectIdRouteConstraint.cs`) so a
  malformed id 404s at routing instead of throwing a `FormatException` inside the driver. Use it on
  any new route that takes a Mongo id.
- Media uploads are raster-only: every accepted content type has a magic-byte signature that
  `MediaController` verifies. SVG was removed deliberately — do not put it back without a
  server-side sanitiser.
