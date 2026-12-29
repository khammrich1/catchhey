"use client";

import type { MediaView } from "@/server/views";

export const ACCEPT = "video/mp4,video/quicktime,image/png,image/jpeg,image/webp";

/** Uses XMLHttpRequest because fetch cannot report upload progress. */
export function uploadFile(file: File, onProgress: (percent: number) => void): Promise<MediaView> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", "/api/media");
    request.responseType = "json";
    request.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    request.onerror = () => reject(new Error("The upload was cut off. Check your connection and try again."));
    request.onload = () => {
      if (request.status === 201) resolve(request.response as MediaView);
      else reject(new Error(request.response?.error?.message ?? "The upload failed. Try again."));
    };
    const form = new FormData();
    form.append("file", file);
    request.send(form);
  });
}
