"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { createPostAction, updatePostAction } from "@/app/actions";
import { CAPTION_LIMITS, captionLength, withBrandDefaults } from "@/lib/caption";
import { PLATFORM_NAMES, PLATFORMS, type Platform } from "@/lib/platforms";
import { checkPost, MAX_IMAGES, MAX_VIDEO_BYTES } from "@/lib/rules";
import type { MediaView } from "@/server/views";
import { Issues } from "./ui";
import { ACCEPT, uploadFile } from "./upload";

export interface EditorBrand {
  id: string;
  name: string;
  platforms: { platform: Platform; hashtags: string[]; landingUrl: string }[];
}

export interface EditorPost {
  id: string;
  title: string;
  notes: string;
  proposedAt: string;
  media: MediaView[];
  captions: Partial<Record<Platform, string>>;
  /** Platforms already sent, whose text can no longer change. */
  locked: Platform[];
}

export function PostEditor({ brands, post }: { brands: EditorBrand[]; post?: EditorPost }) {
  const router = useRouter();
  const [brandId, setBrandId] = useState(brands[0]!.id);
  const brand = brands.find((b) => b.id === brandId)!;
  const [chosen, setChosen] = useState<Platform[]>(
    () => (post ? (Object.keys(post.captions) as Platform[]) : brands[0]!.platforms.map((p) => p.platform)),
  );
  const [title, setTitle] = useState(post?.title ?? "");
  const [notes, setNotes] = useState(post?.notes ?? "");
  const [proposedAt, setProposedAt] = useState(post?.proposedAt ?? "");
  const [media, setMedia] = useState<MediaView[]>(post?.media ?? []);
  const [caption, setCaption] = useState("");
  /** Platforms with their own wording. The rest follow the main caption plus brand defaults. */
  const [custom, setCustom] = useState<Partial<Record<Platform, string>>>(post?.captions ?? {});
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();

  const available = PLATFORMS.filter((p) => brand.platforms.some((x) => x.platform === p) || post?.captions[p] !== undefined);
  const selected = available.filter((p) => chosen.includes(p));
  const mediaLocked = (post?.locked.length ?? 0) > 0;

  function captionFor(platform: Platform) {
    if (custom[platform] !== undefined) return custom[platform];
    const settings = brand.platforms.find((p) => p.platform === platform);
    return settings ? withBrandDefaults(caption, settings) : caption;
  }

  function toggle(platform: Platform) {
    setChosen((now) => (now.includes(platform) ? now.filter((p) => p !== platform) : [...now, platform]));
  }

  async function addFiles(files: File[]) {
    setError(null);
    let next = media;
    try {
      for (const [i, file] of files.entries()) {
        if (file.size > MAX_VIDEO_BYTES) throw new Error(`${file.name} is over 250 MB.`);
        const isVideo = file.type.startsWith("video/");
        if (next.length > 0 && (isVideo || next[0]!.kind === "VIDEO")) {
          throw new Error("A post can have one video or images, not both. Remove what's there first.");
        }
        if (next.length >= MAX_IMAGES) throw new Error(`A post can have up to ${MAX_IMAGES} images.`);
        const label = files.length > 1 ? `Uploading ${i + 1} of ${files.length}` : "Uploading";
        setProgress(`${label}: 0%`);
        const added = await uploadFile(file, (p) => setProgress(p < 100 ? `${label}: ${p}%` : "Checking the file…"));
        next = [...next, added];
        setMedia(next);
      }
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setProgress(null);
    }
  }

  function move(index: number, by: number) {
    const next = [...media];
    const [item] = next.splice(index, 1);
    next.splice(index + by, 0, item!);
    setMedia(next);
  }

  function save() {
    setError(null);
    startSaving(async () => {
      const form = {
        title,
        notes,
        mediaIds: media.map((m) => m.id),
        proposedAt: proposedAt || null,
        targets: selected.map((platform) => ({ platform, caption: captionFor(platform) })),
      };
      const result = post ? await updatePostAction(post.id, form) : await createPostAction(brandId, form);
      if (result.ok) router.push("/queue");
      else setError(result.message);
    });
  }

  return (
    <form
      className="grid items-start gap-6 lg:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <div className="panel space-y-5 p-5">
        {!post && (
          <label className="block">
            <span className="label">Brand</span>
            <select
              className="field"
              value={brandId}
              onChange={(e) => {
                setBrandId(e.target.value);
                setChosen(brands.find((b) => b.id === e.target.value)!.platforms.map((p) => p.platform));
                setCustom({});
              }}
            >
              {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </label>
        )}

        <fieldset>
          <legend className="label">Platforms</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {available.map((platform) => (
              <label key={platform} className="flex min-h-9 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-ink"
                  checked={selected.includes(platform)}
                  onChange={() => toggle(platform)}
                  disabled={post?.locked.includes(platform)}
                />
                {PLATFORM_NAMES[platform]}
              </label>
            ))}
          </div>
        </fieldset>

        <div>
          <p className="label">Media</p>
          {media.length > 0 && (
            <ul className="mb-3 grid grid-cols-3 gap-2 sm:grid-cols-4">
              {media.map((item, i) => (
                <li key={item.id} className="overflow-hidden rounded-lg border border-line">
                  <img
                    src={`/api/media/${item.id}${item.kind === "VIDEO" ? "?poster" : ""}`}
                    alt={item.originalName}
                    className="aspect-square w-full bg-ink object-contain"
                  />
                  <p className="px-2 pt-1 text-xs text-soft tabular-nums">
                    {item.width} × {item.height}
                    {item.durationMs !== null && `, ${Math.round(item.durationMs / 1000)}s`}
                  </p>
                  {!mediaLocked && (
                    <div className="flex justify-between text-sm">
                      <button type="button" className="px-2 py-1 disabled:opacity-30" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move ${item.originalName} earlier`}>‹</button>
                      <button type="button" className="px-1 py-1 text-stop" onClick={() => setMedia(media.filter((m) => m !== item))} aria-label={`Remove ${item.originalName}`}>Remove</button>
                      <button type="button" className="px-2 py-1 disabled:opacity-30" disabled={i === media.length - 1} onClick={() => move(i, 1)} aria-label={`Move ${item.originalName} later`}>›</button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
          {!mediaLocked && (
            <label className="btn w-full border-dashed py-5 has-focus-visible:outline-2">
              {progress ?? "Add 1 video or up to 10 images"}
              <input
                type="file"
                className="sr-only"
                accept={ACCEPT}
                multiple
                disabled={progress !== null}
                onChange={(e) => {
                  const files = [...(e.target.files ?? [])];
                  e.target.value = "";
                  void addFiles(files);
                }}
              />
            </label>
          )}
          <p className="hint mt-2">MP4 or MOV up to 250 MB. PNG, JPG or WebP up to 20 MB each.</p>
        </div>

        {!post && (
          <label className="block">
            <span className="label">Caption</span>
            <textarea className="field" rows={5} value={caption} onChange={(e) => setCaption(e.target.value)} />
            <span className="hint mt-1 block">Each platform gets this plus the brand&apos;s link and hashtags.</span>
          </label>
        )}
        <label className="block">
          <span className="label">Title</span>
          <input className="field" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} disabled={mediaLocked} />
          <span className="hint mt-1 block">YouTube shows this. Other platforms don&apos;t.</span>
        </label>
        <label className="block">
          <span className="label">Suggested time (Los Angeles)</span>
          <input type="datetime-local" className="field" value={proposedAt} onChange={(e) => setProposedAt(e.target.value)} />
        </label>
        <label className="block">
          <span className="label">Note to yourself</span>
          <textarea className="field" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
          <span className="hint mt-1 block">Never published.</span>
        </label>
      </div>

      <div className="space-y-4">
        {selected.length === 0 && <p className="panel p-5 text-sm text-soft">Choose at least one platform.</p>}
        {selected.map((platform) => {
          const text = captionFor(platform);
          const length = captionLength(platform, text);
          const limit = CAPTION_LIMITS[platform];
          const locked = post?.locked.includes(platform);
          return (
            <section key={platform} className="panel p-5" aria-label={`${PLATFORM_NAMES[platform]} version`}>
              <div className="mb-2 flex items-baseline justify-between gap-2">
                <h2 className="font-bold">{PLATFORM_NAMES[platform]}</h2>
                <span className={`text-xs tabular-nums ${length > limit ? "font-bold text-stop" : "text-soft"}`}>{length} of {limit}</span>
              </div>
              <textarea
                className="field"
                rows={6}
                aria-label={`${PLATFORM_NAMES[platform]} caption`}
                value={text}
                disabled={locked}
                onChange={(e) => setCustom({ ...custom, [platform]: e.target.value })}
              />
              {!post && custom[platform] !== undefined && (
                <button
                  type="button"
                  className="mt-1 text-sm underline"
                  onClick={() => setCustom({ ...custom, [platform]: undefined })}
                >
                  Use the main caption again
                </button>
              )}
              <div className="mt-2">
                {locked ? <p className="hint">Already published.</p> : <Issues issues={checkPost(platform, { title, caption: text, media })} />}
              </div>
            </section>
          );
        })}

        {error && <p role="alert" className="rounded-lg bg-stop-bg px-4 py-3 text-sm text-stop">{error}</p>}
        <button className="btn btn-main w-full" disabled={saving || progress !== null || selected.length === 0}>
          {saving ? "Saving…" : post ? "Save changes" : "Save to queue"}
        </button>
        <p className="hint">
          {post ? "Changing an approved post sends it back for approval." : "Nothing publishes until you approve it in the queue."}
        </p>
      </div>
    </form>
  );
}
