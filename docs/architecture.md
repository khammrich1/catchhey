# How GBE Social is built

One Next.js app, one background worker and one PostgreSQL database. The app never publishes. It only puts approved posts on the schedule, and the worker is the only code that publishes.

## Directory structure

```
prisma/
  schema.prisma          Database tables
  migrations/            Database changes, including the safety rules below
  seed.ts                Owner login and the five brands
src/
  app/
    login/               Sign-in page
    (app)/               Signed-in pages: queue, compose, calendar, log, brands, settings
    api/media/           Upload and playback for the signed-in owner
    api/v1/              Bot API (API key)
  components/            Interactive UI
  lib/                   Code shared by browser and server: times, captions, platform rules
  server/                Server-only code
    posts.ts             Drafts, editing, approval, archive
    scheduling.ts        Daily caps, minimum gaps, next open slot
    publisher.ts         Claims due posts, publishes, records every attempt
    platforms/           PlatformAdapter interface and adapters
    media/               ffprobe checks and uploads
    storage/             Local folder or Cloudflare R2
  worker/                The background process
tests/                   Run against a real PostgreSQL database
```

## Main tables

| Table | What it holds |
|---|---|
| `Brand`, `BrandPlatform` | Brand look, plus hashtags, tracked link, daily cap and minimum gap per platform |
| `MediaAsset` | One uploaded file and what ffprobe found in it |
| `Post`, `PostMedia` | One piece of content and its ordered media |
| `PostTarget` | That content on one platform: exact caption, status, time |
| `PublishAttempt` | One row per publish attempt: what was sent, the reply, the error, the link |
| `AuditEvent` | Every approval, edit, schedule change, archive and retry |
| `PlatformConnection` | Encrypted platform logins. Unused while Buffer publishes |
| `ApiKey`, `User`, `Session` | Bot keys (hashed) and the owner login |

Status is per platform, not per post. If Instagram fails and X succeeds, only Instagram is retried.

## Status path

```
DRAFT -> APPROVED -> SCHEDULED -> PUBLISHING -> PUBLISHED
                                            \-> FAILED -> SCHEDULED (manual retry)
```

- Editing the words or media of an approved post sends it back to `DRAFT`. Changing only the time does not.
- `FAILED -> PUBLISHED` happens only when a post reported as unclear turns out to be live.
- Archiving is separate from status. It takes a post off the schedule first.

## Publishing through Buffer

`PUBLISH_MODE` picks the adapter: `mock` for practice, `buffer` for real. Both follow the same `PlatformAdapter` interface, so a direct adapter for one platform could be added later.

- When a post is due, the worker uploads its media to Buffer, then creates the post with "share now". Nothing is sent to Buffer earlier.
- It then asks Buffer until the post is live or has failed. Buffer's post id is saved first, so an unclear result can be checked later from the Log.
- `PostTarget.approvedInPractice` records the mode at approval. A post is refused if the mode has changed since.
- Each Buffer account can belong to only one brand. The database enforces it.
- PNG and WebP images become JPEG for Instagram, which accepts nothing else.
- `tests/buffer-schema.graphql` is copied from Buffer's API reference. Tests check every request against it.

## Why a post cannot publish twice

1. The worker claims a post by moving it to `PUBLISHING` inside a locked transaction. A second worker skips it.
2. The claim also writes a `STARTED` attempt. The database allows one started or successful attempt per target, so a second one is refused even if the code has a bug.
3. If the worker crashes or a platform times out mid-publish, the result is recorded as `UNKNOWN` and the post stops. It is never retried automatically, because the platform may have accepted it. The owner checks the account, then marks it live or retries.
4. Buffer cannot recognize a repeated request. If its reply is lost, the app searches Buffer for the post and never sends it again.

## Daily caps

Caps count by calendar day in `America/Los_Angeles`. They are checked when a post is scheduled and again when it publishes. Going over a cap takes an explicit "schedule anyway", which is recorded. A post more than 60 minutes late is not published, so a restarted worker cannot release a backlog all at once.
