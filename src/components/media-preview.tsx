"use client";

import { useState } from "react";
import type { MediaView } from "@/server/views";

/** The post's video or images, large enough to judge. */
export function MediaPreview({ media }: { media: MediaView[] }) {
  const [index, setIndex] = useState(0);
  const current = media[Math.min(index, media.length - 1)];
  if (!current) return null;

  if (current.kind === "VIDEO") {
    return (
      <video
        className="max-h-[55dvh] w-full bg-ink object-contain"
        src={`/api/media/${current.id}`}
        poster={`/api/media/${current.id}?poster`}
        controls
        playsInline
        preload="none"
        style={{ aspectRatio: `${current.width} / ${current.height}` }}
      />
    );
  }
  return (
    <div className="relative bg-ink">
      <img
        className="max-h-[55dvh] w-full object-contain select-none"
        src={`/api/media/${current.id}`}
        alt={`Image ${index + 1} of ${media.length}: ${current.originalName}`}
        draggable={false}
        style={{ aspectRatio: `${current.width} / ${current.height}` }}
      />
      {media.length > 1 && (
        <div className="absolute inset-x-0 bottom-3 flex items-center justify-center gap-2">
          <button className="btn" onClick={() => setIndex(index - 1)} disabled={index === 0} aria-label="Previous image">‹</button>
          <span className="rounded-lg bg-panel px-3 py-2 text-sm font-semibold tabular-nums">{index + 1} / {media.length}</span>
          <button className="btn" onClick={() => setIndex(index + 1)} disabled={index === media.length - 1} aria-label="Next image">›</button>
        </div>
      )}
    </div>
  );
}
