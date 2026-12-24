# In-App Notifications — Architecture & Review Proposal (V2.0)

> **Status: DESIGN ONLY — NOT ACTIVE.** No table, policy, trigger, API route, or DB write has been created or enabled.
> This document is the review gate before any notification database object is added to Supabase.
> The current UI shows a static "coming soon" placeholder with zero network calls.

## 1. Design constraints (inherited from the existing platform)

- **Anonymous auth only**: `auth.uid()` is the visitor's Supabase Auth UUID. `public.profiles.id` is the same UUID (verified in `controllers/ratingController.js` where `profile.id === req.user.id` is the self-rating check).
- **No service-role key**: `.env` contains only `PORT`, `SUPABASE_URL`, and `SUPABASE_PUBLISHABLE_KEY`. Every backend DB call uses `createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, { global: { headers: { Authorization: "Bearer <visitor token>" } } })` after `middleware/anonymousAuth.js` verifies the token. All proposed objects must work under that model.
- **Additive only**: `CREATE TABLE IF NOT EXISTS` / `CREATE POLICY` on the new table only. Never drop, alter, or weaken existing tables, policies, or RLS.
- **Existing tables referenced (read-only by triggers)**: `profiles(id, public_id, display_name)`, `photos(id, user_id)`, `ratings(id, rater_id, score, photo_id, target_profile_id)`, `comments(id, author_id, photo_id, target_profile_id, body)`.

## 2. Proposed table: `public.notifications`

| Column | Type | Notes |
| --- | --- | --- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` | |
| `recipient_id` | `uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE` | Must equal `auth.uid()` for reads/updates. |
| `actor_id` | `uuid REFERENCES public.profiles(id) ON DELETE SET NULL` | The visitor who triggered the event; never trusted from the client. |
| `type` | `text NOT NULL CHECK (type IN ('photo_rating', 'profile_rating', 'photo_comment', 'profile_comment', 'report_status'))` | |
| `photo_id` | `uuid REFERENCES public.photos(id) ON DELETE SET NULL` | Null for profile-level events. |
| `target_profile_id` | `uuid REFERENCES public.profiles(id) ON DELETE SET NULL` | Null for photo-level events. |
| `score` | `smallint CHECK (score BETWEEN 1 AND 5)` | Rating events only. |
| `body_preview` | `text CHECK (char_length(body_preview) <= 160)` | Truncated plain text; rendered with `escapeHtml()`, never raw HTML. |
| `is_read` | `boolean NOT NULL DEFAULT false` | |
| `read_at` | `timestamptz` | Set when marked read. |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | |

Indexes:
```sql
CREATE INDEX IF NOT EXISTS notifications_recipient_created_idx
    ON public.notifications (recipient_id, created_at DESC);
CREATE INDEX IF NOT EXISTS notifications_recipient_unread_idx
    ON public.notifications (recipient_id, is_read)
    WHERE is_read = false;
```

## 3. Proposed RLS policies (the critical review item)

```sql
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- Visitors may read ONLY their own notifications.
CREATE POLICY "notifications_select_own"
    ON public.notifications FOR SELECT
    TO authenticated
    USING (recipient_id = auth.uid());

-- Visitors may mark ONLY their own notifications as read, and may not clear
-- or change any other column (no deleting, no forging notifications).
CREATE POLICY "notifications_update_own_read_flag"
    ON public.notifications FOR UPDATE
    TO authenticated
    USING (recipient_id = auth.uid())
    WITH CHECK (
        recipient_id = auth.uid()
        AND is_read = true
        AND read_at IS NOT NULL
    );
```

**Intentionally omitted policies:**
- **No `INSERT` policy** for `anon` or `authenticated`: a client must never be able to fabricate notifications for another visitor (spam / harassment / inbox flooding).
- **No `DELETE` policy** for `anon` or `authenticated`: hides evidence and breaks auditability; cleanup is a scheduled retention job (suggested 90 days) run by a privileged operator, not a browser client.
- `anon` gets no access at all.

**Verification required before activation (two anonymous visitors A and B):**
1. A's JWT `GET /notifications` returns only `recipient_id = A`.
2. A's JWT `PATCH /notifications/<B's id>/read` affects 0 rows (must not change B's row).
3. A's JWT direct `INSERT` into `notifications` with `recipient_id = B` is rejected by RLS (42501).
4. A's JWT `DELETE` on `notifications` is rejected by RLS (42501).

## 4. Notification generation flow (server-side triggers only)

Because clients have no `INSERT` privilege, notifications are produced by `SECURITY DEFINER` trigger functions owned by the schema owner, with `SET search_path = public, pg_temp` and `REVOKE ALL ON FUNCTION ... FROM PUBLIC, anon, authenticated;`.

| Event | Source table | Recipient | Type | Notes |
| --- | --- | --- | --- | --- |
| Photo rated (insert or score update) | `ratings` (`photo_id NOT NULL`) | `photos.user_id` | `photo_rating` | Skip if `rater_id = recipient`; update the existing notification for the same `(recipient, actor, photo)` instead of inserting duplicates on score edits; include `score`. |
| Profile rated (insert or score update) | `ratings` (`target_profile_id NOT NULL`) | `target_profile_id` | `profile_rating` | Skip self-rating; dedupe per `(recipient, actor, target_profile_id)`. |
| Comment on photo | `comments` (`photo_id NOT NULL`) | `photos.user_id` | `photo_comment` | Skip self-comment; `body_preview = left(body, 160)`. |
| Comment on profile | `comments` (`target_profile_id NOT NULL`) | `target_profile_id` | `profile_comment` | Skip self-comment; `body_preview = left(body, 160)`. |
| Report status change | `reports` | `reports.reporter_id` | `report_status` | Optional phase 2; requires a moderation status writer, not browser input. |

Trigger pseudo-flow for `AFTER INSERT OR UPDATE OF score ON public.ratings`:
1. Resolve `recipient_id` from `photos.user_id` or `target_profile_id`; if `NULL` or equal to `rater_id`, return `NULL`.
2. If a row exists for `(recipient_id, rater_id, type, photo_id, target_profile_id)`, `UPDATE` its `score`, `created_at = now()`, `is_read = false`, `read_at = NULL` (one inbox row per actor/target).
3. Otherwise `INSERT` the row.
4. Return `NULL` (AFTER trigger).

The same shape applies to `AFTER INSERT ON public.comments`.

## 5. Proposed backend API (not implemented)

All routes use `anonymousAuth` and a per-request Supabase client bound to `req.accessToken`, so RLS scopes every query to `auth.uid()`.

| Method + path | Response | Rules |
| --- | --- | --- |
| `GET /api/notifications?limit=20&offset=0` | `{ success: true, notifications: [...], unread_count, pagination }` | `limit` clamped 1–50; ordered `created_at DESC`; includes `actor` display name + public ID via a read of `profiles` (RLS already allows profile reads). |
| `GET /api/notifications/unread-count` | `{ success: true, unread_count }` | Lightweight count query for the nav badge. |
| `PATCH /api/notifications/:id/read` | `{ success: true, notification }` | `.eq("id", id).eq("recipient_id", req.user.id)`; 404 when 0 rows changed. |
| `PATCH /api/notifications/read-all` | `{ success: true, updated }` | `.eq("recipient_id", req.user.id).eq("is_read", false)`; sets `is_read = true, read_at = now()`. |

Add `routes/notificationRoutes.js`, `controllers/notificationController.js`, and mount `/api/notifications` in `server.js`. Keep the same `{ success, message, diagnostic }` error contract as existing controllers. No schema change is needed for the API itself once the table + RLS exist.

## 6. UI preparation (already present, disabled)

- `public/js/notifications.js` exposes `window.AppNotifications` with `enabled: false` and renders the static "Coming soon" placeholder in the shared nav. It performs **no** `fetch` / Supabase calls.
- `public/js/nav.js` renders `#notificationsBtn` and `#notificationsPanel` inside the shared navbar on all 7 pages.
- CSS lives in `public/css/style.css` under the V2.0 section and uses existing StarChart tokens (no new colors).
- **Activation UI work (after approval)**: set `enabled = true`, poll `GET /api/notifications/unread-count` on a conservative interval, render a badge and list, wire mark-as-read, and add an empty state. All rendered actor names and comment previews must go through `escapeHtml()`.

## 7. Activation checklist (requires explicit approval)

1. Review and run the additive SQL in Supabase SQL Editor (table, indexes, RLS, SECURITY DEFINER trigger functions + triggers, function privilege revokes).
2. Run the 4 RLS verification tests with two anonymous visitors A and B; confirm zero cross-visitor leakage.
3. Confirm a real rating and a real comment between two test visitors generate exactly one notification each, and that a score edit updates rather than duplicates.
4. Implement the 4 API endpoints and flip the UI feature flag.
5. Re-run full page/contrast/mobile regression and clean up test data.
6. Only after all of the above: commit, push, and deploy with explicit user approval.
