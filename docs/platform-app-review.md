# Platform access and app review checklist (fallback)

> **You do not need to do anything in this document.** On December 28, 2026, the plan changed: GBE Social will publish through Buffer, so no developer accounts, app reviews or TikTok application are needed. Keep this as a reference in case you later want to replace Buffer with direct connections.

What you would set up on YouTube, Instagram, X and TikTok for GBE Social to publish directly to accounts you own, without Buffer.

**Rules checked:** December 28, 2026, against each platform's own documentation (linked in each section). Prices, limits and portal screens change, so recheck a section before you act on it if it is more than a couple of months old. Items marked **Unconfirmed** are ones the documentation does not settle.

## Summary

GBE Social is a private tool: one operator, five brands, only accounts you own. That decides which route works on each platform.

| Platform | Review needed for your own accounts? | What you can publish before any review | Cost | Main thing to do on this route |
| --- | --- | --- | --- | --- |
| **YouTube** | No | Public Shorts, up to 100 uploads a day | Free | Create a Google Cloud project |
| **Instagram** | No (Standard Access) | Reels and carousels to accounts added to your app. Public visibility is **unconfirmed** until tested | Free | Create a Meta app and add each brand account |
| **X** | No review step in the signup docs | Everything, once you buy credits | $0.015 per post, **$0.20 per post containing a link** | Create a developer account and buy credits |
| **TikTok** | **Yes** | Nothing on the recommended route | No fee listed in the pages checked | Apply for the Accounts API as a business |

### Which TikTok API to use

The original project plan names TikTok's **Content Posting API**. TikTok's rules for it exclude this app:

- The [Content Sharing Guidelines](https://developers.tiktok.com/docs/en/content-sharing-guidelines) list as not acceptable: "A utility tool to help upload contents to the account(s) you or your team manages."
- The [App Review Guidelines](https://developers.tiktok.com/docs/en/app-review-guidelines) say "Apps must not be for private or personal use."
- Without passing that audit, posts are locked to private viewing.

Use the **Accounts API** in TikTok API for Business instead. Its [authorized uses](https://business-api.tiktok.com/portal/docs/accounts-api-overview/v1.3) include publishing video or photo posts to a brand's owned accounts, and its definition of a developer includes "a business themselves". Do not describe GBE Social as a public product to get through the Content Posting API audit. TikTok can permanently ban an account and business entity for guideline violations.

### Order to do things in, if you switch to this route

1. **TikTok:** apply first. It is the only one waiting on a reviewer.
2. **YouTube:** quickest, with no review and no cost.
3. **Instagram:** no review, but every account must be a professional account.
4. **X:** leave until the X adapter is ready to test, because free signup credits expire after 3 months.

## Before you start on this route

- [ ] **A domain you control, with HTTPS.** The app needs a public address for sign-in callbacks, such as `https://social.example.com`. The examples below use that address. Replace it with yours.
- [ ] **A public address for media**, such as `https://media.example.com`, normally a custom domain on the Cloudflare R2 bucket. Instagram and TikTok download media from a URL, so files on your own computer will not work for them.
- [ ] **A company website** that is live, finished and readable without logging in. TikTok checks this.
- [ ] **An email address on the company website's domain.** TikTok rejects personal addresses such as Gmail.
- [ ] **A privacy policy page** on that website. YouTube's [developer policies](https://developers.google.com/youtube/terms/developer-policies) require one for API apps.
- [ ] **A business document** showing the legal company name, for TikTok.
- [ ] **Login access to each brand's account** on each platform, including any two-factor codes.
- [ ] **A password manager entry per platform.** Several portals show a secret only once.

Never put client secrets or tokens in this repository, in chat, or in a screenshot.

### Callback addresses

Provisional paths for the app. Confirm them against the finished adapters before registering them, because each platform requires an exact match.

| Platform | Callback URL |
| --- | --- |
| YouTube | `https://social.example.com/api/oauth/youtube/callback` |
| Instagram | `https://social.example.com/api/oauth/instagram/callback` |
| X | `https://social.example.com/api/oauth/x/callback` |
| TikTok | `https://social.example.com/api/oauth/tiktok/callback/` (the trailing slash is required) |

---

## 1. TikTok: Accounts API

**Product:** TikTok API for Business, Accounts API
**Permission to request:** `TikTok Accounts` (covers video publishing)
**Review times TikTok states:** about 3 business days for the developer profile, then 2 to 3 business days for the app. No time is given for the separate access form.

### Step 1: Register as a developer

[Official steps](https://business-api.tiktok.com/portal/docs/register-as-a-developer/v1.3)

- [ ] Create a [TikTok for Business account](https://business-api.tiktok.com/portal/docs/create-a-tiktok-for-business-account/v1.3) using your company-domain email.
- [ ] In the [developer portal](https://business-api.tiktok.com/portal), click **Become a Developer**.
- [ ] Choose **Direct Advertiser** as the user type. This describes a business managing its own presence. "Agency" is for client work and "Technology Company" is for software sold to others.
- [ ] Enter the company name and website. The name, the website and the email domain need to match visibly. TikTok says it cannot currently onboard individual developers or personal websites.
- [ ] Explain the use case. Draft text is below.
- [ ] Submit and wait for approval. You cannot create an app until the profile is approved.

### Step 2: Create the app and submit the access form

[App steps](https://business-api.tiktok.com/portal/docs/create-a-developer-app/v1.3) · [Access form](https://bytedance.sg.larkoffice.com/share/base/form/shrlgu4WEvtSXpEDLcCw56u4Rfc), linked from TikTok's [Accounts API guide](https://business-api.tiktok.com/portal/docs/get-started/v1.3)

- [ ] Choose the app name first, because the form asks for it.
- [ ] Complete the **Accounts API Access Application Form** before submitting the app. TikTok has required this order since March 20, 2026. Submit it once, since only the latest submission counts.
- [ ] Have these ready for the form:
  - Legal business name, matching your registration documents
  - The same email used for the developer profile
  - A business document, or the ID of a verified Business Center
  - Use case, including why TikTok's own tools are not enough
  - A screen recording. Prototypes are accepted if the feature is not built yet
  - Estimated accounts: **Less Than 10**
- [ ] In the portal, click **Create an App**, select only the **TikTok Accounts** permission, and submit for review.
- [ ] Upload an app logo, JPG or PNG, at most 512 x 512 px. Account authorization shows an error page without one.

### Step 3: Connect accounts after approval

- [ ] Add the callback URL as a **TikTok account holder redirect URL**. It must use HTTPS and end in `/`, with no port and no query string.
- [ ] Verify the media domain under [URL properties](https://business-api.tiktok.com/portal/docs/manage-url-properties/v1.3) by adding the DNS TXT record TikTok gives you.
- [ ] Open the **TikTok account holder authorization URL** from **My Apps > App Detail > Basic Information** once per brand, signed in as that brand.
- [ ] Publish one test video per brand and check it from a signed-out browser.

### Draft answers for the forms

Fill in the brackets, and check that every statement is true before you submit.

**Use case:**

> [Legal company name] operates several brands and owns their TikTok accounts. We are building an in-house publishing tool, used only by our own staff, to manage the organic presence of those accounts. A staff member uploads a video, writes the caption, reviews a preview and approves the post. The tool then publishes the approved video to the matching brand's TikTok account at the scheduled time. It never publishes without a person's approval.

**Why the API is necessary:**

> We schedule content for several brands across multiple platforms. One approval queue lets us apply the same review step, daily posting limits and audit log to every brand, which separate native tools do not provide.

**Access controls:**

> Access is limited to internal use by our own organization. The app is not offered to outside users. Fewer than 10 TikTok accounts will be authorized, all owned by us.

### Limits the app must respect

[Publishing reference](https://business-api.tiktok.com/portal/docs/publish-a-public-video-post-to-an-owned-account/v1.3)

- Up to 15 video posts per day per account, and 6 per minute.
- MP4, MOV or WebM. 3 to 600 seconds, up to 1 GB, 23 to 60 FPS, at least 360 px on each side. An individual account's maximum length can be shorter.
- Captions up to 2,200 characters.
- Posts promoting your own business need the **Brand Organic** setting on, which adds a "Promotional content" label.
- Access tokens last 1 day and refresh tokens last 1 year.
- Do not download videos from TikTok and repost them elsewhere. Always upload the original file.

### If TikTok says no

You can edit and resubmit a rejected app. Until it is approved, GBE Social can still hold the approved video and caption for you to post by hand in TikTok.

---

## 2. YouTube: Data API v3

**Scopes:** `https://www.googleapis.com/auth/youtube.upload` to upload, and `https://www.googleapis.com/auth/youtube.readonly` to show which channel is connected
**Review:** none needed for this use

**What changed:** YouTube used to lock uploads from unaudited projects to private. It [ended that on November 2, 2026](https://developers.google.com/youtube/v3/revision_history). Its [audit page](https://developers.google.com/youtube/data/guides/quota_and_compliance_audits) now says you do not need an audit to upload public videos within the default quota. Many older guides are out of date on this.

### Step 1: Choose the sign-in mode

This cannot be switched later without making a new project.

| Mode | Use it when | Trade-off |
| --- | --- | --- |
| **Personal** | The Google account that creates the project is the one that manages all the channels | No verification, no warning screen, no 7-day expiry. Only that one Google account can sign in |
| **External, In production** | Channels belong to different Google accounts | You click through an "unverified app" warning. Limited to 100 users, which is plenty |

Start with **Personal** if one Google account manages every channel. **Unconfirmed:** Google's [Personal mode documentation](https://support.google.com/cloud/answer/15549945) does not say whether it works for channels held by a Brand Account. Test one brand channel first, and use External if it returns `client_user_mismatch`.

Do not leave an External project in **Testing**. Sign-ins there expire after 7 days, which would silently break scheduled posts.

### Step 2: Create the project

- [ ] **Personal:** open the [Personal mode page](https://console.cloud.google.com/auth/overview/personal), create a new project, choose **Web application**, and add the YouTube callback URL.
- [ ] **External instead:** create a project in the [Google Cloud console](https://console.cloud.google.com/), set the audience to **External**, add both scopes, create a **Web application** client with the callback URL, then click **Publish app**.
- [ ] Save the client ID and secret straight away. The full secret is not shown again.
- [ ] In the API Library, enable **YouTube Data API v3** for the project.

### Step 3: Connect and test

- [ ] Connect each brand and pick the right channel when Google asks.
- [ ] Upload one test video as **private**, then one as **public**, and check the public one from a signed-out browser.

### Limits the app must respect

- 100 uploads a day per project by default, shared across all brands. The count resets at midnight Pacific.
- Always send a privacy status. If it is left out, the [upload defaults to public](https://developers.google.com/youtube/v3/docs/videos/insert).
- A square or vertical video [up to 3 minutes](https://support.google.com/youtube/answer/15424877) is treated as a Short. A Short over 1 minute with an active copyright claim is blocked worldwide, so the planned 60-second limit is a sensible default.
- YouTube may cut off a project that is inactive for 90 days in a row.

You need the [audit form](https://developers.google.com/youtube/data/guides/quota_and_compliance_audits) only if you outgrow 100 uploads a day.

---

## 3. Instagram: Instagram API with Instagram Login

**Permissions:** `instagram_business_basic` and `instagram_business_content_publish`
**Access level:** Standard Access, which is automatic
**Review:** Meta's [App Review page](https://developers.facebook.com/documentation/instagram-platform/app-review) lists "My app is only for a business I own or manage" as **Not required**

**Why this setup:** Meta now offers three. It recommends the newer **Unified Login** for new integrations and releases new features only there, but that setup needs a business portfolio and a webhook endpoint, and its default configuration requires messaging access. Instagram Login supports Reels and carousels with two permissions, no Facebook Page and no portfolio. Moving to Unified Login later would mean reconnecting accounts and changing the adapter's sign-in and API host.

### Step 1: Prepare each brand account

- [ ] In the Instagram app, switch the account to a **professional** account (Business or Creator).
- [ ] Make sure the account is **public**. Meta requires this to add it to the app.

### Step 2: Create the Meta app

[Official steps](https://developers.facebook.com/documentation/instagram-platform/create-an-instagram-app)

- [ ] Register at [developers.facebook.com](https://developers.facebook.com/apps) and click **Create App**.
- [ ] Choose the **Other** use case, then the **Business** type. If the dashboard instead offers **Manage messaging & content on Instagram**, choose that.
- [ ] Add the **Instagram** product and open **API setup with Instagram login**.
- [ ] Under **Generate access tokens**, add each brand's Instagram account. If Instagram sends a tester invite, accept it on the web under **Settings > Website permissions > Apps and websites > Tester Invites**.
- [ ] Under **Set up Instagram business login**, add the callback URL.
- [ ] Save the **Instagram App ID** and **Instagram App Secret**. These differ from the Meta app ID and secret shown at the top of the dashboard.
- [ ] Skip **Complete App Review**.

### Step 3: Connect and check visibility

- [ ] Connect one brand and publish one image, one carousel and one Reel.
- [ ] Open each post from a signed-out browser, or from an account with no role on the app.

**Unconfirmed:** Meta's Instagram pages say Standard Access is all you need for accounts you own. Its general [App Modes page](https://developers.facebook.com/documentation/development/build-and-test/app-modes) says posts made while an app is in Development mode are visible only to people with a role on the app. This test settles which applies.

If the posts are hidden, switch the app to Live mode. Meta's setup guide says that requires connecting a business that has passed [Business Verification](https://developers.facebook.com/documentation/development/release/business-verification).

### Limits the app must respect

[Publishing guide](https://developers.facebook.com/documentation/instagram-platform/content-publishing) · [Media specifications](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media)

- **Images must be JPEG**, up to 8 MB, between 4:5 and 1.91:1. The app accepts PNG and WebP, so it has to convert them.
- Carousels allow up to 20 items, so the app's limit of 10 fits. All images are cropped to match the first one.
- Reels can be 3 seconds to 15 minutes and up to 300 MB. 9:16 is recommended.
- Captions allow 2,200 characters, 30 hashtags and 20 @ tags.
- Meta's guide gives both 50 and 100 posts per 24 hours. Treat 50 as the ceiling. The planned cap of 1 a day is far below it.
- Media must be at a public URL when the post is published.
- Tokens last 60 days. An expired token cannot be refreshed, so the app should refresh well before then.

### If you ever need full review

This applies only if GBE Social starts serving accounts you do not own or manage. You would need Business Verification, a 1024 x 1024 icon, a privacy policy URL, login instructions for reviewers, at least one successful API call, and a screen recording for each permission.

---

## 4. X: API v2

**Scopes:** `tweet.read`, `tweet.write`, `users.read`, `media.write`, `offline.access`
**Review:** the [signup steps](https://docs.x.com/x-api/getting-started/getting-access) are an agreement and a short use-case profile, with no review stage listed

X's scope table now calls the media scope `media` and lists `media.write` as a deprecated alias that still works. Check which name the console offers when you create the app.

### What it costs

There is no subscription. You [buy credits up front](https://docs.x.com/x-api/getting-started/pricing).

| Example month | Posts | Without links | With a link in every post |
| --- | --- | --- | --- |
| 1 brand, 1 post a day | 30 | $0.45 | $6.00 |
| 5 brands, 1 post a day | 150 | $2.25 | $30.00 |
| 5 brands, 3 posts a day | 450 | $6.75 | $90.00 |

A tracked link such as `airlock.tv/x` in the post text triggers the higher price. Putting the link in the profile bio and leaving it out of routine posts avoids most of the cost.

**Unconfirmed:** the pricing page lists no rate for uploading media. Compare the credit balance before and after the first image and video posts.

### Step 1: Create the developer account and app

- [ ] Sign in at [console.x.com](https://console.x.com) with the X account that should own the app. One app can serve all five brands, and X prohibits duplicate apps for the same use case.
- [ ] Accept the agreement and complete the profile. Draft text is below.
- [ ] Click **New App**, then set up OAuth 2.0 with the type **Web App**.
- [ ] Add the callback URL. For local testing use `http://127.0.0.1`, not `localhost`.
- [ ] Save the **Client ID** and **Client Secret**. They are shown once. Ignore older guides that use OAuth 1.0a keys, which are disabled for new apps.

**Use case draft:**

> In-house publishing tool for the X accounts of brands we own. A staff member writes and approves each post, and the tool publishes it at the scheduled time with any attached image or video. It does not reply, like, follow, send messages or collect data about other users.

### Step 2: Add credits safely

- [ ] Set a **spending limit** before buying anything. $10 a month is enough for testing.
- [ ] Buy a small amount of credit. X advertises [$20 in free credits](https://docs.x.com/x-api/getting-started/free-credits) after a first purchase with a new card, expiring after 3 months.
- [ ] Leave auto-recharge off until you know your normal monthly use.

### Step 3: Connect and test

- [ ] Connect each brand while signed in to X as that brand.
- [ ] Publish one text post, one image post and one video post, checking the credit balance after each.

### Limits the app must respect

- **Never post the same or nearly the same content from several brand accounts.** X's [developer policy](https://docs.x.com/developer-terms/policy) prohibits it. Write a separate version for each brand.
- X asks automated accounts to carry an "Automated" label. The guidelines do not say whether scheduled posts approved by a person count. The label is under **Settings > Your account > Automation** if you want to be cautious.
- Images up to 5 MB each. X's Ads API documentation gives 4 images per post, so treat 4 as the limit here too until tested. A 10-image carousel needs trimming for X.
- Videos up to 20 minutes and 512 MB for accounts without X Premium.
- Access tokens last 2 hours. Refresh tokens last about 6 months and work **once**, so the app must save the new one every time.

---

## What direct connections would mean for the app build

These apply to direct adapters. Buffer has its own API, limits and sign-in. X's rule against near-identical posts across your accounts applies whichever way you publish.

- **TikTok adapter:** build for the Accounts API (`business-api.tiktok.com`), not the Content Posting API. The sign-in flow, endpoints and permission names differ.
- **Media storage:** Instagram and TikTok need public HTTPS URLs without redirects. Local disk storage works only with the mock adapter.
- **Images:** convert to JPEG for Instagram. Limit X to 4 images.
- **Links on X:** warn in the composer when a post contains a link, because it costs about 13 times more.
- **Cross-posting:** warn when two brands have near-identical X posts.
- **Tokens:** refresh on a schedule and show connection health, since lifetimes range from 2 hours to 1 year.

## Progress tracker (only if you switch to this route)

| Step | TikTok | YouTube | Instagram | X |
| --- | --- | --- | --- | --- |
| Developer account created | [ ] | [ ] | [ ] | [ ] |
| App created | [ ] | [ ] | [ ] | [ ] |
| Access approved or not needed | [ ] | Not needed | Not needed | Not needed |
| Credentials saved in password manager | [ ] | [ ] | [ ] | [ ] |
| First brand connected | [ ] | [ ] | [ ] | [ ] |
| Public test post confirmed signed out | [ ] | [ ] | [ ] | [ ] |
