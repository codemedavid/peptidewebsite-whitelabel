"use client";

// Per-product protocol detail fields (FEATURES.STORE_PROTOCOL_DETAILS) for the
// Protocols manager. Rendered only when brand.protocolDetailsEntitled; the
// server re-checks the grant on save (saveProtocolsAction) and strips the
// fields from the storefront without it.

import { useState } from "react";
import type { Protocol } from "../types";
import { uploadStorefrontImageAction } from "@/actions/media";

type Props = {
  protocol: Protocol;
  onChange: (patch: Partial<Protocol>) => void;
};

/** Textarea lines ↔ list. Blank lines are kept while typing; the server drops them. */
const toLines = (list: string[] | undefined): string => (list ?? []).join("\n");
const fromLines = (text: string): string[] => text.split("\n");

/** Photo + short description + general info + how-to-use steps. */
export function ProtocolDetailsIntro({ protocol, onChange }: Props) {
  const [isUploading, setIsUploading] = useState(false);

  const handlePhoto = async (files: FileList | null) => {
    const file = Array.from(files ?? []).find((f) => f.type.startsWith("image/"));
    if (!file) {
      if (files && files.length > 0) alert("Please pick an image file.");
      return;
    }
    setIsUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("kind", "protocol-image");
      const res = await uploadStorefrontImageAction(fd);
      if ("url" in res) onChange({ photo: res.url });
      else alert(res.error);
    } catch {
      alert("Photo upload failed. Please try again.");
    } finally {
      setIsUploading(false);
    }
  };

  const photo = protocol.photo ?? "";
  const addLabel = photo ? "Replace photo" : "+ Add photo";

  return (
    <>
      <div>
        <div className="small">Product photo</div>
        <div className="admin-field__hint" style={{ marginBottom: 10 }}>
          Shown at the top of this guide so customers know which product it is.
        </div>
        <div className="protocols-thumb-grid">
          {photo && (
            <div className="protocols-thumb">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photo} alt={`${protocol.name || "Product"} photo`} className="protocols-thumb__img" />
              <button
                type="button"
                className="protocols-thumb__remove"
                aria-label="Remove product photo"
                onClick={() => onChange({ photo: "" })}
              >
                ×
              </button>
            </div>
          )}
          <label className="protocols-thumb protocols-thumb--add" style={{ cursor: "pointer" }}>
            <span>{isUploading ? "Uploading…" : addLabel}</span>
            <input
              type="file"
              accept="image/*"
              style={{ display: "none" }}
              disabled={isUploading}
              onChange={(e) => {
                void handlePhoto(e.target.files);
                e.target.value = "";
              }}
            />
          </label>
        </div>
      </div>

      <div>
        <div className="small">Short description</div>
        <input
          value={protocol.summary ?? ""}
          maxLength={200}
          placeholder="e.g. Once-weekly support for appetite control"
          onChange={(e) => onChange({ summary: e.target.value })}
        />
      </div>

      <div>
        <div className="small">General information</div>
        <textarea
          value={protocol.overview ?? ""}
          maxLength={2000}
          placeholder="What this product is and what it's for"
          onChange={(e) => onChange({ overview: e.target.value })}
        />
      </div>

      <div>
        <div className="small">How to use (one step per line)</div>
        <textarea
          value={toLines(protocol.steps)}
          placeholder={"Wipe the vial top with alcohol\nDraw the dose\nInject into the belly area"}
          onChange={(e) => onChange({ steps: fromLines(e.target.value) })}
        />
      </div>
    </>
  );
}

/** Precautions + storage after reconstitution. */
export function ProtocolDetailsCare({ protocol, onChange }: Props) {
  return (
    <>
      <div>
        <div className="small">Precautions / warnings (one per line)</div>
        <textarea
          value={toLines(protocol.precautions)}
          placeholder={"Not for pregnant or breastfeeding women\nStop use and consult a doctor if…"}
          onChange={(e) => onChange({ precautions: fromLines(e.target.value) })}
        />
      </div>

      <div>
        <div className="small">Storage after reconstitution</div>
        <input
          value={protocol.storageAfter ?? ""}
          maxLength={500}
          placeholder="e.g. Keep refrigerated, use within 28 days"
          onChange={(e) => onChange({ storageAfter: e.target.value })}
        />
      </div>
    </>
  );
}
