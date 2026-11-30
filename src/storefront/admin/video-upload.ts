// Browser → ImageKit direct video upload for the Reconstitution Videos admin.
//
// The server only signs (getReconVideoUploadAuthAction: staff permission +
// operator grant + tenant folder). The bytes go straight to ImageKit, so a
// 100 MB phone video never touches our 4.5 MB-capped server actions. XHR (not
// fetch) because the owner needs upload progress on big files.

import { getReconVideoUploadAuthAction } from "@/actions/info-hub";
import { safeVideoFileName, videoUploadError } from "@/lib/storefront/recon-videos";

const IMAGEKIT_UPLOAD_URL = "https://upload.imagekit.io/api/v1/files/upload";

export type VideoUploadResult = { url: string } | { error: string };

function imageKitErrorMessage(body: string): string {
  try {
    const msg = (JSON.parse(body) as { message?: unknown }).message;
    if (typeof msg === "string" && msg.trim()) return `Upload failed: ${msg.trim()}`;
  } catch {
    // not JSON; fall through
  }
  return "Upload failed. Please try again, or upload to YouTube and paste the link.";
}

export async function uploadReconVideo(
  file: File,
  onProgress: (fraction: number) => void,
): Promise<VideoUploadResult> {
  const invalid = videoUploadError({ name: file.name, type: file.type, size: file.size });
  if (invalid) return { error: invalid };

  const signed = await getReconVideoUploadAuthAction();
  if ("error" in signed) return { error: signed.error };
  const { auth } = signed;

  const form = new FormData();
  form.append("file", file);
  form.append("fileName", safeVideoFileName(file.name));
  form.append("publicKey", auth.publicKey);
  form.append("signature", auth.signature);
  form.append("expire", String(auth.expire));
  form.append("token", auth.token);
  form.append("folder", auth.folder);
  form.append("checks", auth.checks);
  form.append("useUniqueFileName", "true");
  form.append("tags", "recon-video");

  return new Promise<VideoUploadResult>((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", IMAGEKIT_UPLOAD_URL);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      if (xhr.status < 200 || xhr.status >= 300) {
        resolve({ error: imageKitErrorMessage(xhr.responseText) });
        return;
      }
      try {
        const url = (JSON.parse(xhr.responseText) as { url?: unknown }).url;
        resolve(typeof url === "string" && url ? { url } : { error: "Upload finished but no link came back. Please retry." });
      } catch {
        resolve({ error: "Upload finished but the reply was unreadable. Please retry." });
      }
    };
    xhr.onerror = () => resolve({ error: "Connection lost during upload. Check your internet and retry." });
    xhr.onabort = () => resolve({ error: "Upload cancelled." });
    xhr.send(form);
  });
}
