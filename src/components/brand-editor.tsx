"use client";

import { useState, useTransition } from "react";
import { saveBrandAction, type BrandForm } from "@/app/actions";
import { PLATFORM_NAMES } from "@/lib/platforms";
import { uploadFile } from "./upload";

const COLORS = [["primaryColor", "Main color"], ["secondaryColor", "Second color"], ["accentColor", "Accent color"]] as const;
const TEXT = [["name", "Name"], ["website", "Website"], ["headingFont", "Heading font"], ["bodyFont", "Body font"]] as const;

export function BrandEditor({ brandId, initial }: { brandId: string; initial: BrandForm }) {
  const [form, setForm] = useState(initial);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const [uploading, setUploading] = useState(false);

  function set(change: Partial<BrandForm>) {
    setMessage(null);
    setForm((now) => ({ ...now, ...change }));
  }
  const setPlatform = (index: number, change: Partial<BrandForm["platforms"][number]>) =>
    set({ platforms: form.platforms.map((p, i) => (i === index ? { ...p, ...change } : p)) });

  async function uploadLogo(file: File) {
    setUploading(true);
    try {
      const media = await uploadFile(file, () => undefined);
      set({ logoMediaId: media.id });
    } catch (error) {
      setMessage({ ok: false, text: (error as Error).message });
    } finally {
      setUploading(false);
    }
  }

  return (
    <form
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const result = await saveBrandAction(brandId, form);
          setMessage(result.ok ? { ok: true, text: "Saved." } : { ok: false, text: result.message });
        });
      }}
    >
      <section className="panel grid gap-5 p-5 sm:grid-cols-2">
        {TEXT.map(([key, label]) => (
          <label key={key} className="block">
            <span className="label">{label}</span>
            <input className="field" value={form[key]} onChange={(e) => set({ [key]: e.target.value })} />
          </label>
        ))}
        <label className="block sm:col-span-2">
          <span className="label">What it sells</span>
          <textarea className="field" rows={2} value={form.description} onChange={(e) => set({ description: e.target.value })} />
        </label>
        <div className="flex flex-wrap gap-5 sm:col-span-2">
          {COLORS.map(([key, label]) => (
            <label key={key} className="block">
              <span className="label">{label}</span>
              <span className="flex items-center gap-2">
                <input type="color" className="h-10 w-14 rounded border border-line" value={form[key]} onChange={(e) => set({ [key]: e.target.value })} />
                <span className="text-sm text-soft tabular-nums">{form[key]}</span>
              </span>
            </label>
          ))}
        </div>
        <div className="flex items-center gap-4 sm:col-span-2">
          {form.logoMediaId && <img src={`/api/media/${form.logoMediaId}`} alt="Logo" className="size-16 rounded-lg border border-line object-contain" />}
          <label className="btn has-focus-visible:outline-2">
            {uploading ? "Uploading…" : form.logoMediaId ? "Replace logo" : "Upload logo"}
            <input
              type="file"
              className="sr-only"
              accept="image/png,image/jpeg,image/webp"
              disabled={uploading}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void uploadLogo(file);
              }}
            />
          </label>
          {form.logoMediaId && <button type="button" className="text-sm text-stop underline" onClick={() => set({ logoMediaId: null })}>Remove</button>}
        </div>
      </section>

      {form.platforms.map((p, i) => (
        <fieldset key={p.platform} className="panel p-5">
          <legend className="sr-only">{PLATFORM_NAMES[p.platform]}</legend>
          <label className="flex items-center gap-3 font-bold">
            <input type="checkbox" className="size-5 accent-ink" checked={p.enabled} onChange={(e) => setPlatform(i, { enabled: e.target.checked })} />
            {PLATFORM_NAMES[p.platform]}
          </label>
          {p.enabled && (
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <label className="block">
                <span className="label">Handle</span>
                <input className="field" placeholder="@name" value={p.handle} onChange={(e) => setPlatform(i, { handle: e.target.value })} />
              </label>
              <label className="block">
                <span className="label">Tracked link</span>
                <input className="field" value={p.landingUrl} onChange={(e) => setPlatform(i, { landingUrl: e.target.value })} />
              </label>
              <label className="block sm:col-span-2">
                <span className="label">Default hashtags</span>
                <input className="field" placeholder="#one #two" value={p.hashtags} onChange={(e) => setPlatform(i, { hashtags: e.target.value })} />
              </label>
              <NumberField label="Most posts per day" value={p.dailyCap} min={1} onChange={(dailyCap) => setPlatform(i, { dailyCap })} />
              <NumberField label="Minutes between posts" value={p.minGapMinutes} min={0} onChange={(minGapMinutes) => setPlatform(i, { minGapMinutes })} />
            </div>
          )}
        </fieldset>
      ))}

      <div className="flex items-center gap-4">
        <button className="btn btn-main" disabled={pending || uploading}>{pending ? "Saving…" : "Save brand"}</button>
        {message && <p role="status" className={`text-sm ${message.ok ? "text-go" : "text-stop"}`}>{message.text}</p>}
      </div>
    </form>
  );
}

function NumberField(props: { label: string; value: number; min: number; onChange: (value: number) => void }) {
  return (
    <label className="block">
      <span className="label">{props.label}</span>
      <input
        type="number"
        className="field"
        required
        min={props.min}
        value={Number.isNaN(props.value) ? "" : props.value}
        onChange={(e) => props.onChange(e.target.valueAsNumber)}
      />
    </label>
  );
}
