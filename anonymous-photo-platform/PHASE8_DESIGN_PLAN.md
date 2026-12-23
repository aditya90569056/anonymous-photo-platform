# Phase 8 Design Implementation Plan — StarChart Design System → RateMyMate

**Reference:** `C:\Users\an634\Downloads\starchart-DESIGN.md` (exact specification, no new design system invented).
**Scope:** `public/index.html`, `public/upload.html`, `public/search.html`, `public/profile.html`, `public/report.html`, `public/css/style.css`; minimal CSP font allowance in `server.js`. All API contracts, auth, uploads, ratings, comments, search, reports, Supabase schema and RLS remain untouched.

---

## 1. Exact tokens (implemented as CSS custom properties in `style.css`)

| Token | Exact value | RateMyMate use |
|---|---|---|
| Deep Space / Surface Base | `#1E1B4B` | `body` background, navbar, header surfaces |
| Raised Surface | `#2E2A6E` | All `.card` surfaces |
| Sunken Surface | `#141136` | `.form-control`, `.form-select`, progress track, ID chips |
| Overlay Surface | `#3D3890` | Tooltips / elevated overlays |
| Nebula | `#A78BFA` | Secondary buttons, focus/hover borders, links, nebula glow |
| Star | `#FDE047` | Primary CTA, active rating stars, elevated photo cards |
| Success / Warning / Error / Info | `#4ADE80` / `#FBBF24` / `#F87171` / `#60A5FA` | Alerts, status badges, destructive actions, hints |
| Locked | `#8B82C3` | Locked status token (defined for fidelity) |

Semantic text/border tokens not given explicit hex in the reference are derived from the Nebula family to meet its ≥4.5:1 contrast rule: `content-primary #FFFFFF`, `content-secondary #DDD6FE`, `content-tertiary #C4B5FD`, `default-border #4B4499`. Verified contrast: content-secondary ≥ 6.98:1 and content-tertiary ≥ 5.25:1 on all four surfaces (Deep Space, Raised, Sunken, Overlay).

**Typography:** Fredoka (headlines), DM Sans (body), Space Mono (public IDs / mono). Loaded from Google Fonts; `server.js` CSP allows `fonts.googleapis.com` (style) and `fonts.gstatic.com` (font) only. Exact scale: h1 36/1.2 bold, h2 28/1.25 bold, h3 22/1.3 semibold, h4 18/1.35 semibold, body 16/1.5, small 14/1.5, tiny 12/1.4 medium, mono 14/1.6.

**Spacing:** `--sp-1:4px`, `--sp-2:8px`, `--sp-3:16px`, `--sp-4:24px`, `--sp-5:32px`, `--sp-6:48px`, `--sp-7:64px`, `--sp-8:96px`.
**Radii:** `--radius-sm:8px`, `--radius-md:12px`, `--radius-lg:16px`, `--radius-pill:9999px`, `--radius-circle:50%`.
**Glows:** `--glow-nebula-sm/md/lg` = 8/16/32px `#A78BFA` at 30/40/50%; `--glow-star-sm/md/lg` = 8/16/32px `#FDE047` at 35/50/60%. Never combined on one element (reference Do/Don't #5).

## 2. Component mapping

| StarChart component | RateMyMate translation |
|---|---|
| Primary (Star Yellow) button | Hero "Upload a photo", navbar "Upload Photo", "Submit report", "Post", "Save nickname", "Save" — pill, `#FDE047` fill, `#1E1B4B` text, hover brighten + `glow-star-sm`, active dim, disabled 0.4 |
| Secondary (Nebula) button | Nav "Search"/"My Profile", "Refresh", "Load more", "View profile", "Cancel" — pill, transparent, nebula text + 2px nebula border, hover 15% purple tint + `glow-nebula-sm` |
| Ghost button | "Report" links on photo cards, comments, profiles and profile photos; comment "Edit" — pill, transparent, content-secondary text, hover 10% purple tint |
| Destructive button | "Delete" on own photos/comments — `#F87171` fill, white text, hover brighten + 12px red 40% glow |
| Default card | Raised `#2E2A6E`, 1px default border, 16px radius, 24px padding — upload form, my photos, search results, profile cards, comment card, report form/list |
| Elevated (Achievement) card | `.photo-card` in feed — raised surface, 1px star border, `glow-star-md`, 24px padding; hero section uses `glow-nebula-lg` (never star + nebula on same element) |
| Input | Sunken `#141136`, 12px radius, 10px 16px padding, 2px default border, DM Sans 16px; hover/focus nebula + `glow-nebula-sm`; invalid red + 8px red 30% glow; disabled 0.4. Labels 14px 600 content-secondary 6px bottom; helper 12px content-tertiary 4px top |
| Filter chip | Search/feed quick actions and visitor IDs — pill, 4px 14px (status 4px 12px), Space Mono 14px for `RM-XXXXXX`, active nebula fill + `glow-nebula-sm` |
| Status badge | Report `open` = Warning `#FBBF24` 20% fill / `#FBBF24` text; `reviewed` = Success `#4ADE80`; `dismissed` = Error `#F87171`; 12px 600, pill |
| List | Report "Your submitted reports" — transparent rows, 1px divider, 12px 16px padding, hover 8% purple, active 15% purple |
| Rating controls | `.rating-star-btn` 1–5: inactive sunken pill + nebula border, active `#FDE047` fill + `#1E1B4B` text + `glow-star-md` + short star-burst pulse on save; `.btn-warning` active state mapped identically |
| Comment sections | 1px default dividers, 12px 16px item padding, 8% hover tint, DM Sans body 16px; Edit/Delete/Report each paired with text labels |
| Nebula / star backdrop | Deep Space `#1E1B4B` base with subtle radial nebula gradients (rgba `#A78BFA`), subtle star-dot texture via CSS radial gradients — no extra images or dependencies |

## 3. Responsive & accessibility

- Desktop and mobile: 8px spacing grid, 24px card padding, nav wraps cleanly on narrow viewports; touch targets ≥44px on `max-width: 575px` (reference Do/Don't #7).
- `:focus-visible` on all interactive elements: 2px nebula outline + `glow-nebula-sm`.
- All text ≥4.5:1 contrast; no pure white backgrounds; minimum 14px body text (small = 14px, tiny helper = 12px only for helper text as specified).
- Icons always paired with text labels (reference Do/Don't #8).

## 4. Verification plan

1. `node --check` on `server.js`; restart-free check via temporary port-3001 server for CSP headers.
2. In-app browser: load all 5 pages on desktop (1280×800) and mobile (~390×844), check computed styles (colors, fonts, radii, spacing), no console errors, no blocked font/CSP requests.
3. Functional regression: feed/rating create+update+cleanup, comment create+edit+delete, upload+delete, search by ID/nickname, profile feedback + nickname, report form submit + own list (clean up any test report rows via SQL).
4. Report results, modified files, visual changes, and remaining issues; wait before any major architectural change or deployment.
