"use client";

// Reconstitution Videos (#videos, #videos/<key>, /videos/<key>).
//
// Every video is a LINK the owner pasted (lib/storefront/recon-videos.ts), so
// the page ships thumbnails only: the provider's player loads when a viewer
// taps play, one at a time. Twenty tutorials cost twenty small images, not
// twenty iframes. Each card carries the shared ShareLinkButton, so the owner
// (or a customer) can copy a link that opens THIS video with a chat preview.

import { useEffect, useMemo, useState } from "react";

import type { Brand } from "../types";
import { useStore } from "../store";
import { BackLink } from "../components/BackLink";
import { ShareLinkButton } from "../components/ShareProductButton";
import {
  DEFAULT_RECON_PAGE,
  findVideoIndexByLinkKey,
  parseVideoUrl,
  providerLabel,
  videoLinkKeys,
  videoShareUrl,
  type ReconVideo,
} from "@/lib/storefront/recon-videos";
import "./recon-videos.css";

const ALL = "__all";
const GENERAL = "__general";

interface ReconVideosPageProps {
  brand: Brand;
  onBack: () => void;
  /** Link key from #videos/<key> or the /videos/<key> route. */
  openKey?: string | null;
}

export function ReconVideosPage({ brand, onBack, openKey }: ReconVideosPageProps) {
  const { products } = useStore();
  const videos = useMemo(() => brand.reconVideos ?? [], [brand.reconVideos]);
  const page = brand.reconVideosPage ?? DEFAULT_RECON_PAGE;
  const keys = useMemo(() => videoLinkKeys(videos), [videos]);
  const linkedIndex = useMemo(() => findVideoIndexByLinkKey(videos, openKey), [videos, openKey]);

  const [filter, setFilter] = useState(ALL);
  const [query, setQuery] = useState("");
  const [playing, setPlaying] = useState<string | null>(null);

  // Only products that actually have a video become filter chips.
  const productName = useMemo(() => new Map(products.map((p) => [p.id, p.name])), [products]);
  const chips = useMemo(() => {
    const ids: string[] = [];
    videos.forEach((v) => v.productIds.forEach((id) => {
      if (productName.has(id) && !ids.includes(id)) ids.push(id);
    }));
    return ids;
  }, [videos, productName]);
  const hasGeneral = videos.some((v) => !v.productIds.some((id) => productName.has(id)));

  const shown = videos
    .map((video, index) => ({ video, index }))
    .filter(({ video }) => {
      if (filter === GENERAL && video.productIds.some((id) => productName.has(id))) return false;
      if (filter !== ALL && filter !== GENERAL && !video.productIds.includes(filter)) return false;
      const q = query.trim().toLowerCase();
      if (!q) return true;
      const names = video.productIds.map((id) => productName.get(id) ?? "").join(" ");
      return `${video.title} ${video.note ?? ""} ${names}`.toLowerCase().includes(q);
    });

  // A shared link scrolls to its video and marks it.
  useEffect(() => {
    if (linkedIndex < 0) return;
    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const t = window.setTimeout(() => {
      document
        .getElementById(`video-${keys[linkedIndex]}`)
        ?.scrollIntoView({ block: "center", behavior: reduceMotion ? "auto" : "smooth" });
    }, 60);
    return () => window.clearTimeout(t);
  }, [linkedIndex, keys]);

  return (
    <section className="page rv" id="videos" aria-labelledby="rv-title">
      <div className="page__container rv__container">
        <BackLink onClick={onBack} label="Back" />
        <header className="rv__head">
          <p className="rv__eyebrow">How-to library</p>
          <h1 className="page__title rv__title" id="rv-title">{page.title}</h1>
          {page.intro && <p className="rv__intro">{page.intro}</p>}
        </header>

        {page.safety.length > 0 && (
          <aside className="rv__safety" aria-label="Important safety reminders">
            <div className="rv__safety-icon" aria-hidden>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                <path d="M12 8v4M12 16h.01" />
              </svg>
            </div>
            <div>
              <h2 className="rv__safety-title">Important safety reminders</h2>
              <ul className="rv__safety-list">
                {page.safety.map((line, i) => <li key={i}>{line}</li>)}
              </ul>
            </div>
          </aside>
        )}

        <div className="rv__tools">
          <label className="rv__search">
            <span className="sf-sr-only">Search videos</span>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
              <circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" />
            </svg>
            <input
              type="search"
              value={query}
              placeholder="Search by product or keyword"
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          {(chips.length > 0 || hasGeneral) && (
            <div className="rv__chips" role="group" aria-label="Filter by product">
              <FilterChip active={filter === ALL} onClick={() => setFilter(ALL)} label="All" />
              {chips.map((id) => (
                <FilterChip key={id} active={filter === id} onClick={() => setFilter(id)} label={productName.get(id) ?? ""} />
              ))}
              {hasGeneral && chips.length > 0 && (
                <FilterChip active={filter === GENERAL} onClick={() => setFilter(GENERAL)} label="General" />
              )}
            </div>
          )}
        </div>

        <div className="rv__grid">
          {shown.map(({ video, index }) => (
            <VideoCard
              key={video.id}
              video={video}
              linkKey={keys[index]}
              brandName={brand.name}
              highlighted={index === linkedIndex}
              playing={playing === video.id}
              onPlay={() => setPlaying(video.id)}
              productNames={video.productIds.map((id) => productName.get(id)).filter((n): n is string => !!n)}
            />
          ))}
          {shown.length === 0 && (
            <p className="rv__empty">
              {videos.length === 0 ? "Videos are coming soon." : "No videos match your search."}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

function FilterChip({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button type="button" className={`rv__chip${active ? " is-active" : ""}`} aria-pressed={active} onClick={onClick}>
      {label}
    </button>
  );
}

interface VideoCardProps {
  video: ReconVideo;
  linkKey: string;
  brandName: string;
  highlighted: boolean;
  playing: boolean;
  onPlay: () => void;
  productNames: string[];
}

function VideoCard({ video, linkKey, brandName, highlighted, playing, onPlay, productNames }: VideoCardProps) {
  const embed = parseVideoUrl(video.url);
  if (!embed) return null;
  const vertical = embed.vertical ? " rv__frame--vertical" : "";
  const external = embed.provider === "link";

  return (
    <article id={`video-${linkKey}`} className={`rv-card${highlighted ? " is-linked" : ""}`}>
      <div className={`rv__frame${vertical}`}>
        {playing && embed.provider === "file" ? (
          <video src={embed.embedUrl} controls autoPlay playsInline preload="metadata" />
        ) : playing && !external ? (
          <iframe
            src={embed.embedUrl}
            title={video.title}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
          />
        ) : (
          <a
            className="rv__facade"
            href={embed.watchUrl}
            target={external ? "_blank" : undefined}
            rel={external ? "noopener noreferrer" : undefined}
            onClick={(e) => {
              if (external) return;
              e.preventDefault();
              onPlay();
            }}
            aria-label={`Play ${video.title}`}
          >
            {embed.thumbnail ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={embed.thumbnail} alt="" loading="lazy" decoding="async" width={480} height={360} />
            ) : (
              <span className="rv__facade-fill" aria-hidden />
            )}
            <span className="rv__play" aria-hidden>
              <svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l11-6.5z" /></svg>
            </span>
            <span className="rv__provider">{providerLabel(embed.provider)}</span>
          </a>
        )}
      </div>
      <div className="rv-card__body">
        {productNames.length > 0 && (
          <p className="rv-card__products">{productNames.join(" · ")}</p>
        )}
        <h3 className="rv-card__title">{video.title}</h3>
        {video.note && <p className="rv-card__note">{video.note}</p>}
        <div className="rv-card__actions">
          <ShareLinkButton
            buildUrl={(origin) => videoShareUrl(origin, linkKey)}
            title={brandName ? `${video.title} · ${brandName}` : video.title}
            noun="video"
            variant="row"
          />
          <a className="rv-card__open" href={embed.watchUrl} target="_blank" rel="noopener noreferrer">
            Open in {providerLabel(embed.provider)} ↗
          </a>
        </div>
      </div>
    </article>
  );
}
