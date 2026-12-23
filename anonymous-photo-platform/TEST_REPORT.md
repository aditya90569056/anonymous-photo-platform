# RateMyMate — Browser Test Report (Phase 7)

**Date:** December 24, 2026
**Environment:** Local dev server `npm run dev` at `http://localhost:3000`, tested in the OpenCode in-app browser (Chromium) against live Supabase project.
**Session used:** One newly created anonymous session `RM-876840` (approved before testing). Your `RM-3326` session and data were not touched, except for reading public photos/profile and temporarily adding then deleting a photo rating and a profile feedback rating.
**Access tokens:** Never printed, copied, or stored in chat or this report.

---

## Overall result: 39 PASS / 0 FAIL (1 non-blocking UX note)

All core flows and all database/API security protections passed runtime verification in a real browser.

---

## 1. Anonymous identity & session reuse

| Test | Result | Evidence |
|---|---|---|
| First visit creates anonymous session + profile | PASS | `/auth/v1/signup` 200, `POST /api/users/profile` 201, navbar shows `Visitor-RM-876840 (RM-876840)` |
| Reload reuses the same session (no second account) | PASS | Same public ID `RM-876840` and same auth user ID after reload; `localStorage` key `sb-qbqadcbhncruamkimais-auth-token` reused |
| Navigation across all pages keeps same visitor | PASS | `Visitor-RM-876840` on `/`, `/upload.html`, `/search.html`, `/profile.html`, `/report.html` |
| Nickname edit and restore | PASS | Changed to `Verify Temp`, navbar updated, restored to `Visitor-RM-876840` |

## 2. Homepage feed & photo ratings

| Test | Result | Evidence |
|---|---|---|
| Public feed loads newest first with author, caption, counts | PASS | `GET /api/photos` 200; 2 cards from `Visitor-RM-3326 (RM-3326)`, images loaded (Storage GET 200), 0 unexpected console errors |
| Create photo rating (1–5) via UI | PASS | Clicked `5` → "Your rating: 5/5", summary `⭐ 5.0 (1)` |
| Update existing rating score | PASS | Clicked `4` → "Your rating: 4/5", summary `⭐ 4.0 (1)`, count stayed 1 |
| Rating owner change rejected | PASS | Direct `PATCH /rest/v1/ratings` setting `rater_id` → `403` (`42501`, "Only score and updated_at may be updated on a rating.") |
| Rating target change rejected | PASS | Direct `PATCH` setting `photo_id` → `403` (`42501`, same trigger message) |
| Normal score PATCH still allowed | PASS | `PATCH { score: 5 }` → `200` |
| Test rating cleanup | PASS | `DELETE` own rating row → `204`; feed ratings back to "No ratings yet" |
| Self-rating on own photo blocked | PASS (note) | `PUT /api/ratings/photo/<own-photo>` blocked by RLS, but API returns generic `500 "Could not save photo rating."` instead of `403`. Security holds; friendlier status/message is a small future UX improvement. |

## 3. Comments (create, edit, immutability, delete)

| Test | Result | Evidence |
|---|---|---|
| Toggle comment panel and post comment | PASS | Comment "Browser verification comment" appeared; badge updated `0 → 1` |
| Edit own comment body via UI | PASS | `PUT /api/comments/:id` → body became "Browser verification comment edited"; badge stayed 1 |
| Comment owner change rejected | PASS | Direct `PATCH` setting `author_id` → `403` (`42501`, "Only body may be updated on a comment.") |
| Comment target change rejected | PASS | Direct `PATCH` setting `photo_id = null, target_profile_id = ...` → `403` (`42501`, same trigger) |
| Normal body PATCH still allowed | PASS | `PATCH { body: ... }` → `200` |
| Delete own comment via UI | PASS | Panel returned to "No comments yet.", badge `1 → 0` |

## 4. Photo upload & delete

| Test | Result | Evidence |
|---|---|---|
| Reject disallowed file type (frontend) | PASS | `.txt` → "Only JPEG, PNG, and WebP images are allowed." |
| Upload valid PNG + caption | PASS | "Photo uploaded successfully.", appeared in "My photos" and feed with caption "Browser verification photo" |
| Delete own photo (DB + Storage) | PASS | "Photo deleted.", "You have not uploaded any photos yet." |

## 5. Search & profiles

| Test | Result | Evidence |
|---|---|---|
| Search by public ID `RM-3326` | PASS | Result card `Visitor-RM-3326 / Public ID: RM-3326 / View profile` |
| Search by nickname `Visitor-RM-3326` | PASS | Same result card |
| Public profile page (`/profile.html?id=RM-3326`) | PASS | Nickname, public ID, member date, photos, feedback and comment sections rendered, 0 unexpected errors |
| Profile presentation feedback 5 → 3 (non-own profile) | PASS | "Average: 3.0 / 5 (1 rating)", "Your feedback: 3/5"; cleaned up via `DELETE` → `204` |
| Own profile self-rating blocked in UI | PASS | Shows "You cannot rate your own profile." and no 1–5 buttons |

## 6. Reports API & standalone page (`/report.html`)

| Test | Result | Evidence |
|---|---|---|
| `/report.html` reachable directly | PASS | `200`; navbar visitor rendered |
| Deep link prefill `?type=photo&id=...` | PASS | `targetType = photo`, `targetId = abfaf95a-...` |
| Submit report via form | PASS | "Report submitted. Thank you for helping keep the site safe."; row appears in "Your submitted reports" with `photo / open / other` |
| Client-supplied `status`/`reporter_id` ignored | PASS | `POST /api/reports` with `status: "dismissed"` and foreign `reporter_id` → `201`, created row has `status: "open"` and real `reporter_id` |
| Invalid `targetType` | PASS | `400` |
| Invalid `reason` | PASS | `400` |
| Missing `targetId` | PASS | `400` |
| Details over 1000 chars | PASS | `400` |
| Nonexistent target | PASS | `404` |
| DB exactly-one-target constraint | PASS | Direct multi-target INSERT → `400` |
| `GET /api/reports/mine` | PASS | `200`, lists own reports only |
| RLS own-only report rows | PASS | Direct `SELECT` returns only rows with `reporter_id = session.user.id` |
| No `PUT`/`DELETE` report API routes | PASS | `PUT /api/reports/:id` → `404`, `DELETE /api/reports/:id` → `404` |
| DB blocks report UPDATE/DELETE | PASS | Direct `PATCH` → `403`, `DELETE` → `403` |
| `anon` role denied on `reports` | PASS | Direct REST with publishable key → `401` |
| Unauthenticated `/api/reports/mine` | PASS | `401` |

**Console hygiene:** Every browser console error during testing came from an intentional negative probe (400/401/403/404). No unexpected JS exceptions or broken assets were observed.

---

## Cleanup required in Supabase SQL Editor

The two verification report rows cannot be deleted through the API by design. Please run:

```sql
delete from public.reports
where id in (
  '1605a9d9-0de8-49c8-a5b0-916f8c4c1852',
  'd74a17eb-480e-4dbd-bb7f-3a1e82485e8c'
);
```

Already cleaned up during the test:
- Temporary photo rating (`6925e0f4-...`) deleted (`204`).
- Temporary profile feedback rating (`0491d52f-...`) deleted (`204`).
- Temporary comment (`02a15682-...`) deleted through the UI.
- Temporary uploaded photo (`d03260ae-...`) deleted through the UI (also removes the Storage file).
- Temporary nickname change reverted to `Visitor-RM-876840`.

**Remaining footprint:** One anonymous auth user + profile `RM-876840` created in the in-app browser as approved; no photos, ratings, or comments remain from it.

---

## Files changed in this test step

None — this was read-only testing plus this report file (`TEST_REPORT.md`).
`public/js/feed.js`, `public/js/comments.js`, and `public/js/profile.js` remain untouched, awaiting approval before report buttons are integrated.
