# GBE Social

Approve and schedule social posts for all your brands in one place. Nothing publishes until you approve it.

**The app starts in practice mode.** Everything works, but nothing is sent to a real account. When you're ready, it publishes to Instagram, YouTube, X and TikTok [through Buffer](#publish-for-real-with-buffer), so you don't need a developer account on any of them.

## Run it on Windows

You need [Docker Desktop](https://www.docker.com/products/docker-desktop/) and [Git](https://git-scm.com/download/win). Docker brings everything else, including the database and FFmpeg.

1. Start Docker Desktop and wait until it says the engine is running.
2. Open PowerShell and download the code. Pick a folder outside OneDrive, because OneDrive can lock files while they build.

   ```powershell
   cd $HOME
   git clone https://github.com/khammrich1/catchhey.git
   cd catchhey
   ```

3. Make your settings file and open it:

   ```powershell
   Copy-Item .env.example .env
   notepad .env
   ```

4. Fill in `OWNER_EMAIL` and `OWNER_PASSWORD`. The password needs at least 12 characters and must not contain `$`. Save and close Notepad.
5. Start the app. The first time takes several minutes.

   ```powershell
   docker compose up --build -d
   ```

6. Open <http://localhost:3000> and sign in.

| To do this | Run this in the `catchhey` folder |
|---|---|
| Stop the app | `docker compose down` |
| Start it again | `docker compose up -d` |
| Get the newest version | `git pull`, then `docker compose up --build -d` |
| See what went wrong | `docker compose logs --tail 100` |
| Change your login | Edit `.env`, then `docker compose up -d` |
| Back up posts and settings | `docker compose exec db pg_dump -U gbe -f /tmp/backup.sql gbe_social`, then `docker compose cp db:/tmp/backup.sql backup.sql` |

`docker compose down` keeps your posts and uploads. Adding `-v` to it deletes them.

Posts go out only while the app is running. If the computer is off or asleep at the scheduled time, a post up to 60 minutes late still goes out. After that it waits in the Log for you.

## Try the whole flow

1. **New post:** upload a video or images, write a caption, and save it to the queue.
2. **Queue:** pick a time a minute from now, then swipe right or press Approve.
3. **Log:** within about 15 seconds of that time, the practice publish shows up.

To try a failure, put `[mock:fail-once]` in a caption, then press Retry in the Log. `[mock:timeout]` shows what happens when a platform never confirms.

## Publish for real with Buffer

Set up the app first, using the steps above.

**1. Connect your accounts in Buffer**

1. Make an account at [buffer.com](https://buffer.com). The free plan connects up to three accounts.
2. In Buffer, connect each brand's Instagram, YouTube, X and TikTok with its normal login.
3. Instagram has to be a Professional account, which is free. In the Instagram app, look for the option to switch to a professional account in your settings. Buffer can't publish to a personal one by itself.

**2. Give the app a Buffer key**

1. Open [Buffer's API settings](https://publish.buffer.com/settings/api) and create a key. If it asks for permissions, select all of them. Uploading media needs `assets:write`.
2. Copy the key. In PowerShell, open your settings file:

   ```powershell
   cd $HOME\catchhey
   notepad .env
   ```

3. Paste the key between the quotes on the `BUFFER_API_KEY` line. Save and close Notepad. Never put the key in a chat, an email or the repository.
4. Restart the app: `docker compose up -d`

**3. Match brands to accounts**

1. In the app, open **Settings**. Your Buffer accounts should be listed.
2. Open **Brands**, choose a brand, and pick its account under each platform's **Publishes to**. Save.

**4. Go live**

1. Open `.env` again and change `PUBLISH_MODE="mock"` to `PUBLISH_MODE="buffer"`.
2. Run `docker compose up -d`. The app now says **Live** instead of **Practice mode**.
3. Start with one post on one account, and check it on the platform.

To go back to practice, change the line back to `mock` and run `docker compose up -d`.

Good to know:

- The app hands a post to Buffer only when it's due, so until then you can still change or stop it here. That also means this computer has to be on at the scheduled time.
- Posts you approved in practice mode are never sent for real. They go to the Log, where you can retry them.
- YouTube videos publish as public Shorts, marked "not made for kids". TikTok videos get the "Promotional content" label unless you turn it off for that brand.
- If a post fails, retry it from this app's Log, not in Buffer. Doing both could post it twice.

## Bot API

Make a key under **Settings**. Bots can upload media, add drafts and read the queue. They can't approve, schedule or publish.

| Request | What it does |
|---|---|
| `GET /api/v1/brands` | Brands, platforms, hashtags, links and caps |
| `POST /api/v1/media` | Uploads one file in a form field named `file`. Returns its `id` |
| `POST /api/v1/drafts` | Adds a draft to your queue |
| `GET /api/v1/queue` | Lists posts. Optional: `brand`, `status`, `limit`, `cursor` |

```bash
curl http://localhost:3000/api/v1/media \
  -H "Authorization: Bearer $GBE_KEY" -F file=@clip.mp4

curl http://localhost:3000/api/v1/drafts \
  -H "Authorization: Bearer $GBE_KEY" -H "Content-Type: application/json" \
  -H "Idempotency-Key: airlock-clip-42" \
  -d '{
    "brand": "airlock",
    "platforms": ["YOUTUBE", "X"],
    "title": "Screen every caller",
    "caption": "Your callers wait in line, screened.",
    "captions": { "X": "Screen every caller before they go live." },
    "mediaIds": ["ID_FROM_THE_UPLOAD"],
    "proposedAt": "2027-01-15T09:00:00-08:00",
    "notes": "Cut from the demo at 2:10"
  }'
```

- `proposedAt` is only a suggestion. You set the real time when you approve.
- The brand's link and hashtags are added for you. Send `"addBrandDefaults": false` to skip that.
- Each platform in the reply has an `issues` list. Errors in it block approval.
- Sending the same `Idempotency-Key` again returns the first draft instead of adding another.

## Work on the code

Needs Node 22.12 or newer, PostgreSQL 16 and FFmpeg.

```bash
npm install
cp .env.example .env        # fill in the OWNER lines
npm run db:generate && npm run db:migrate && npm run db:seed
npm run dev                 # app
npm run worker              # publishing, in a second terminal
```

Tests empty their database, so they use a separate one named `gbe_social_test`. Set `TEST_DATABASE_URL` if yours is elsewhere, then run `npm test`.

How it fits together: [docs/architecture.md](docs/architecture.md).
