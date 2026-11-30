import * as ImagePicker from "expo-image-picker";
import { uploadDirect } from "@/api/client";
import { adminBridge, unwrap } from "@/features/admin/bridge";
import { videoFileName, videoMimeFor } from "@/features/community/lib/attachments";
import { appVideoError } from "./info-hub";

/**
 * Reconstitution Videos: camera roll → ImageKit, straight from the phone.
 *
 * The website signs ONE tenant-folder upload (getReconVideoUploadAuthAction:
 * "videos" staff permission + the operator grant), then the bytes go to
 * ImageKit directly — a video is far past what an API request can carry.
 * Returns the hosted .mp4/.mov URL, which the website plays as a "file" video.
 */

const IMAGEKIT_UPLOAD_URL = "https://upload.imagekit.io/api/v1/files/upload";

export class VideoPickError extends Error {}

export type PickedVideo = { uri: string; name: string; type: string; title: string };

type UploadAuth = { publicKey: string; token: string; expire: number; signature: string; folder: string; checks: string };

/** ImageKit-safe name: "My Tirz video!!.MOV" → "my-tirz-video.mov". */
function safeName(raw: string): string {
  const m = /\.([a-z0-9]{2,4})$/i.exec(raw);
  const ext = m ? m[1].toLowerCase() : "mp4";
  const base = raw
    .replace(/\.[^.]*$/, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${base || "video"}.${ext}`;
}

/** Library → a video ready to upload, or null when cancelled. Throws VideoPickError with a reason to show. */
export async function pickReconVideo(): Promise<PickedVideo | null> {
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) throw new VideoPickError("Allow photo access in Settings to choose a video.");
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["videos"], allowsEditing: false });
  const asset = result.canceled ? null : result.assets[0];
  if (!asset) return null;
  const type = videoMimeFor(asset.mimeType, asset.fileName);
  const name = videoFileName(type, asset.fileName);
  const problem = appVideoError({ size: asset.fileSize, mimeType: type, name });
  if (problem) throw new VideoPickError(problem);
  return { uri: asset.uri, name: safeName(name), type, title: name.replace(/\.[^.]+$/, "") };
}

/** Upload a picked video; resolves the hosted URL or throws with a message for the owner. */
export async function uploadReconVideo(video: PickedVideo, signal?: AbortSignal): Promise<string> {
  const { auth } = unwrap(await adminBridge.call<{ auth: UploadAuth } | { error: string }>("getReconVideoUploadAuthAction"));
  const uploaded = await uploadDirect<{ url?: string }>(
    IMAGEKIT_UPLOAD_URL,
    {
      publicKey: auth.publicKey,
      signature: auth.signature,
      expire: String(auth.expire),
      token: auth.token,
      fileName: video.name,
      folder: auth.folder,
      checks: auth.checks,
      useUniqueFileName: "true",
      tags: "recon-video",
    },
    { uri: video.uri, name: video.name, type: video.type },
    signal,
  );
  if (!uploaded.url) throw new Error("The upload finished but no link came back. Please try again.");
  return uploaded.url;
}
