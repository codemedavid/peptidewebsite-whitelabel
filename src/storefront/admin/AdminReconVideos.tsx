"use client";

// Store-admin: Reconstitution Videos.
//
// The owner pastes a TITLE and a LINK (YouTube, Vimeo, Facebook, TikTok,
// Google Drive or an .mp4) — nothing is uploaded, so the store stores ~200
// bytes per video. Each saved video gets a share link (/videos/<name>) with a
// Copy button, ready to paste into Messenger/Viber/FB. Saves through
// saveReconVideosAction (operator grant re-checked server-side) and mirrors
// into the live brand via setTweak so the open storefront updates at once.

import { useMemo, useState } from "react";

import type { Brand } from "../types";
import { useStore } from "../store";
import { saveReconVideosAction } from "@/actions/info-hub";
import { uploadReconVideo } from "./video-upload";
import {
  DEFAULT_RECON_PAGE,
  MAX_RECON_VIDEOS,
  MAX_VIDEO_NOTE,
  MAX_VIDEO_TITLE,
  normalizeReconPage,
  normalizeReconVideos,
  parseVideoUrl,
  providerLabel,
  videoLinkKeys,
  videoShareUrl,
  type ReconVideo,
} from "@/lib/storefront/recon-videos";
import "./info-hub.css";

type Draft = { id: string | null; title: string; url: string; note: string; productIds: string[] };
const EMPTY_DRAFT: Draft = { id: null, title: "", url: "", note: "", productIds: [] };

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function AdminReconVideos({ brand, onBack }: { brand: Brand; onBack: () => void }) {
  const { products, setTweak, toast } = useStore();
  const [videos, setVideos] = useState<ReconVideo[]>(brand.reconVideos ?? []);
  const initialPage = brand.reconVideosPage ?? DEFAULT_RECON_PAGE;
  const [title, setTitle] = useState(initialPage.title);
  const [intro, setIntro] = useState(initialPage.intro);
  const [safety, setSafety] = useState(initialPage.safety.join("\n"));
  // showPageVideos is false while there are no videos yet, so an empty store
  // starts with the switch ON (the page appears with the first video).
  const [showPage, setShowPage] = useState(
    brand.showPageVideos === true || (brand.reconVideos ?? []).length === 0,
  );
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [productQuery, setProductQuery] = useState("");
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  // null = idle; 0..1 = upload in flight.
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const uploading = uploadProgress !== null;

  const onPickVideo = async (file: File | undefined) => {
    if (!file || uploading) return;
    setUploadProgress(0);
    try {
      const res = await uploadReconVideo(file, setUploadProgress);
      if ("error" in res) {
        toast(res.error);
        return;
      }
      const fallbackTitle = file.name.replace(/\.[^.]+$/, "").slice(0, MAX_VIDEO_TITLE);
      setDraft((d) => ({ ...d, url: res.url, title: d.title.trim() ? d.title : fallbackTitle }));
      toast("Video uploaded. Check the title, then press + Add video.");
    } catch {
      toast("Upload failed. Please sign in again and retry.");
    } finally {
      setUploadProgress(null);
    }
  };

  const preview = draft.url.trim() ? parseVideoUrl(draft.url) : null;
  const linkInvalid = draft.url.trim() !== "" && !preview;
  const canAdd = !!preview && draft.title.trim() !== "" && videos.length < MAX_RECON_VIDEOS;
  const keys = useMemo(() => videoLinkKeys(videos), [videos]);
  const productName = useMemo(() => new Map(products.map((p) => [p.id, p.name])), [products]);
  const matchingProducts = products.filter((p) => p.name.toLowerCase().includes(productQuery.trim().toLowerCase()));
  const origin = typeof window === "undefined" ? "" : window.location.origin;

  const change = (next: ReconVideo[]) => {
    setVideos(next);
    setDirty(true);
  };

  const commitDraft = () => {
    if (!canAdd || !preview) return;
    const row: ReconVideo = {
      id: draft.id ?? `v${Date.now().toString(36)}`,
      title: draft.title.trim(),
      url: preview.watchUrl,
      productIds: draft.productIds,
      ...(draft.note.trim() ? { note: draft.note.trim() } : {}),
    };
    change(draft.id ? videos.map((v) => (v.id === draft.id ? row : v)) : [...videos, row]);
    setDraft(EMPTY_DRAFT);
    toast(draft.id ? "Video updated. Press Save to publish." : "Video added. Press Save to publish.");
  };

  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= videos.length) return;
    const next = [...videos];
    [next[i], next[j]] = [next[j], next[i]];
    change(next);
  };

  const remove = (id: string) => {
    if (!confirm("Remove this video from your page?")) return;
    change(videos.filter((v) => v.id !== id));
  };

  const toggleProduct = (pid: string) =>
    setDraft((d) => ({
      ...d,
      productIds: d.productIds.includes(pid) ? d.productIds.filter((x) => x !== pid) : [...d.productIds, pid],
    }));

  const save = async () => {
    if (saving) return;
    setSaving(true);
    const page = { title, intro, safety: safety.split("\n") };
    try {
      const res = await saveReconVideosAction({ videos, page, showPage });
      if ("error" in res) {
        toast(res.error);
        return;
      }
      const clean = normalizeReconVideos(videos);
      setVideos(clean);
      setTweak({
        reconVideos: clean,
        reconVideosPage: normalizeReconPage(page),
        showPageVideos: showPage && clean.length > 0,
      });
      setDirty(false);
      toast("Videos saved");
    } catch {
      toast("Couldn't save. Please sign in again and retry.");
    } finally {
      setSaving(false);
    }
  };

  const copyLink = async (key: string, id: string) => {
    const ok = await copyText(videoShareUrl(origin, key));
    if (ok) {
      setCopied(id);
      window.setTimeout(() => setCopied((c) => (c === id ? null : c)), 1800);
    } else {
      toast("Copy blocked by the browser. Select the link and copy it.");
    }
  };

  return (
    <div className="admin">
      <header className="admin-form__bar">
        <button className="admin-form__back" onClick={onBack}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M19 12H5M12 19l-7-7 7-7" />
          </svg>
          Dashboard
        </button>
        <h1 className="admin-form__title">🎬 Reconstitution Videos</h1>
        <div className="admin-form__bar-spacer" />
        <a className="admin-btn admin-btn--ghost" href="#videos" target="_blank" rel="noopener noreferrer">View page</a>
        <button className="admin-form__save" onClick={save} disabled={saving}>
          {saving ? "Saving…" : dirty ? "Save changes" : "Save"}
        </button>
      </header>

      <div className="admin-form__body">
        {/* ── Add / edit ─────────────────────────────────────────── */}
        <div className="admin-form__card">
          <h2 className="admin-form__section">{draft.id ? "Edit video" : "Add a video"}</h2>
          <div className="admin-field__hint" style={{ marginTop: -10, marginBottom: 16 }}>
            Paste a link from YouTube (set it to <strong>Unlisted</strong> if you don&rsquo;t want it public),
            Facebook, TikTok, Vimeo or Google Drive, or upload a video file from your phone or computer
            (MP4 or MOV). Links load fastest for customers; uploads are best for short clips.
          </div>

          <div className="admin-field">
            <label className="admin-field__label" htmlFor="rv-title">Title</label>
            <input id="rv-title" className="admin-input" maxLength={MAX_VIDEO_TITLE} value={draft.title}
              placeholder="e.g. How to reconstitute Tirzepatide 10mg"
              onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
          </div>

          <div className="admin-field">
            <label className="admin-field__label" htmlFor="rv-url">Video link</label>
            <input id="rv-url" className="admin-input" inputMode="url" value={draft.url}
              placeholder="https://youtu.be/…"
              aria-invalid={linkInvalid}
              onChange={(e) => setDraft({ ...draft, url: e.target.value })} />
            <div className="ih-upload">
              <span className="ih-upload__or">or</span>
              <label className={`admin-btn admin-btn--ghost ih-upload__btn${uploading ? " is-busy" : ""}`} aria-disabled={uploading}>
                <input type="file" accept="video/mp4,video/quicktime,video/webm,video/*" hidden disabled={uploading}
                  onChange={(e) => { void onPickVideo(e.target.files?.[0]); e.currentTarget.value = ""; }} />
                {uploading ? `Uploading… ${Math.round((uploadProgress ?? 0) * 100)}%` : "⬆ Upload a video file"}
              </label>
              {uploading && (
                <progress className="ih-upload__bar" max={1} value={uploadProgress ?? 0}
                  aria-label="Video upload progress" />
              )}
            </div>
            {linkInvalid && <div className="ih-error">That doesn&rsquo;t look like a web link. Paste the full address.</div>}
            {preview && (
              <div className="ih-preview">
                {preview.thumbnail ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={preview.thumbnail} alt="" width={120} height={90} />
                ) : (
                  <span className="ih-preview__blank" aria-hidden>▶</span>
                )}
                <span>
                  <strong>{providerLabel(preview.provider)}</strong>
                  {preview.provider === "link"
                    ? " · can't play inside your page, so it opens in a new tab"
                    : " · plays right on your page"}
                </span>
              </div>
            )}
          </div>

          <div className="admin-field">
            <label className="admin-field__label">
              Which products is this for? {draft.productIds.length > 0 && `(${draft.productIds.length})`}
            </label>
            {products.length > 8 && (
              <input className="admin-input" style={{ marginBottom: 8 }} placeholder="Search products"
                value={productQuery} onChange={(e) => setProductQuery(e.target.value)} />
            )}
            <div className="ih-picklist">
              {matchingProducts.map((p) => (
                <label key={p.id} className={`ih-pick${draft.productIds.includes(p.id) ? " is-on" : ""}`}>
                  <input type="checkbox" checked={draft.productIds.includes(p.id)} onChange={() => toggleProduct(p.id)} />
                  <span>{p.name}</span>
                </label>
              ))}
              {products.length === 0 && <span className="admin-field__hint">No products yet.</span>}
            </div>
            <div className="admin-field__hint">
              Customers can filter videos by product, and each ticked product shows a &ldquo;How to
              reconstitute&rdquo; button. Leave all unticked for a general video.
            </div>
          </div>

          <div className="admin-field">
            <label className="admin-field__label" htmlFor="rv-note">Short note (optional)</label>
            <textarea id="rv-note" className="admin-textarea" rows={2} maxLength={MAX_VIDEO_NOTE} value={draft.note}
              placeholder="e.g. Add 2 mL bacteriostatic water. Makes 10 doses of 1 mg."
              onChange={(e) => setDraft({ ...draft, note: e.target.value })} />
          </div>

          <div style={{ display: "flex", gap: 10 }}>
            <button className="admin-btn" onClick={commitDraft} disabled={!canAdd || uploading}>
              {draft.id ? "Update video" : "+ Add video"}
            </button>
            {draft.id && (
              <button className="admin-btn admin-btn--ghost" onClick={() => setDraft(EMPTY_DRAFT)}>Cancel</button>
            )}
          </div>
        </div>

        {/* ── Your videos ───────────────────────────────────────── */}
        <div className="admin-form__card">
          <h2 className="admin-form__section">Your videos ({videos.length})</h2>
          {dirty && <div className="ih-dirty">You have unsaved changes. Press Save so the links work.</div>}
          {videos.length === 0 && <div className="admin-field__hint">No videos yet. Add your first one above.</div>}
          <ul className="ih-list">
            {videos.map((v, i) => {
              const embed = parseVideoUrl(v.url);
              const url = videoShareUrl(origin, keys[i]);
              const names = v.productIds.map((id) => productName.get(id)).filter(Boolean).join(", ");
              return (
                <li key={v.id} className="ih-row">
                  {embed?.thumbnail ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img className="ih-row__thumb" src={embed.thumbnail} alt="" width={96} height={72} loading="lazy" />
                  ) : (
                    <span className="ih-row__thumb ih-preview__blank" aria-hidden>▶</span>
                  )}
                  <div className="ih-row__main">
                    <strong className="ih-row__title">{v.title}</strong>
                    <span className="ih-row__meta">
                      {embed ? providerLabel(embed.provider) : "Link"} · {names || "General"}
                    </span>
                    <div className="ih-share">
                      <input className="admin-input ih-share__url" readOnly value={url}
                        aria-label={`Share link for ${v.title}`} onFocus={(e) => e.currentTarget.select()} />
                      <button className="admin-btn ih-share__btn" onClick={() => void copyLink(keys[i], v.id)}>
                        {copied === v.id ? "Copied ✓" : "Copy link"}
                      </button>
                    </div>
                  </div>
                  <div className="ih-row__tools">
                    <button className="admin-icon-btn" title="Move up" aria-label="Move up" onClick={() => move(i, -1)} disabled={i === 0}>↑</button>
                    <button className="admin-icon-btn" title="Move down" aria-label="Move down" onClick={() => move(i, 1)} disabled={i === videos.length - 1}>↓</button>
                    <button className="admin-icon-btn" title="Edit" aria-label="Edit"
                      onClick={() => setDraft({ id: v.id, title: v.title, url: v.url, note: v.note ?? "", productIds: v.productIds })}>✎</button>
                    <button className="admin-icon-btn admin-icon-btn--danger" title="Delete" aria-label="Delete" onClick={() => remove(v.id)}>✕</button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        {/* ── Page settings ─────────────────────────────────────── */}
        <div className="admin-form__card">
          <h2 className="admin-form__section">Page settings</h2>
          <div className="admin-field">
            <label className="admin-check">
              <input type="checkbox" checked={showPage} onChange={(e) => { setShowPage(e.target.checked); setDirty(true); }} />
              <span>Show the Videos page on my website</span>
            </label>
            <div className="admin-field__hint">The page and its menu link appear once you have at least one video.</div>
          </div>
          <div className="admin-field">
            <label className="admin-field__label" htmlFor="rv-page-title">Page title</label>
            <input id="rv-page-title" className="admin-input" value={title}
              onChange={(e) => { setTitle(e.target.value); setDirty(true); }} />
          </div>
          <div className="admin-field">
            <label className="admin-field__label" htmlFor="rv-intro">Intro</label>
            <textarea id="rv-intro" className="admin-textarea" rows={2} value={intro}
              onChange={(e) => { setIntro(e.target.value); setDirty(true); }} />
          </div>
          <div className="admin-field">
            <label className="admin-field__label" htmlFor="rv-safety">Important safety reminders (one per line)</label>
            <textarea id="rv-safety" className="admin-textarea" rows={6} value={safety}
              onChange={(e) => { setSafety(e.target.value); setDirty(true); }} />
            <div className="admin-field__hint">Shown in a highlighted box above your videos. Leave empty to hide the box.</div>
          </div>
        </div>
      </div>
    </div>
  );
}
