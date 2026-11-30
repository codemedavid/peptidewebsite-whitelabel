"use client";

// Checkout needle-size picker (FEATURES.STORE_NEEDLE_CHOICE).
//
// The comparison is DRAWN TO SCALE: every needle shares one mm→px factor and a
// common ruler, so 8 mm really is ~63% of 1/2 inch on screen. Each option is a
// radio card (label + mm + inch reading); the drawing doubles as the picker.
// An owner photo, when uploaded, sits underneath as the real-life reference.
// The value sent to the server is the option ID; placement stamps the label.

import type { NeedleChoiceConfig } from "@/lib/storefront/needle-choice";
import { mmToInchLabel } from "@/lib/storefront/needle-choice";
import { imageUrl } from "@/lib/media/image-url";
import "./needle-choice.css";

/** px per mm in the drawing's own coordinate space (scales with the SVG). */
const PX_PER_MM = 9;
const HUB_W = 34;
const BARREL_W = 54;

interface NeedleChoicePickerProps {
  config: NeedleChoiceConfig;
  value: string;
  onChange: (id: string) => void;
  /** Show the "required" error state. */
  invalid?: boolean;
}

export function NeedleChoicePicker({ config, value, onChange, invalid }: NeedleChoicePickerProps) {
  const longest = Math.max(...config.options.map((o) => o.lengthMm), 1);
  const rulerMm = Math.ceil(longest / 5) * 5;

  return (
    <fieldset className={`needle${invalid ? " is-invalid" : ""}`}>
      <legend className="needle__legend">
        {config.label}
        {config.required && <span className="needle__req"> *</span>}
      </legend>
      {config.help && <p className="needle__help">{config.help}</p>}

      <div className="needle__options" role="radiogroup" aria-label={config.label}>
        {config.options.map((o) => {
          const checked = value === o.id;
          return (
            <label key={o.id} className={`needle__opt${checked ? " is-checked" : ""}`}>
              <input
                type="radio"
                name="needle-size"
                value={o.id}
                checked={checked}
                onChange={() => onChange(o.id)}
                className="needle__radio"
              />
              <NeedleDrawing lengthMm={o.lengthMm} rulerMm={rulerMm} />
              <span className="needle__label">{o.label}</span>
              <span className="needle__measure">
                {o.lengthMm} mm · {mmToInchLabel(o.lengthMm)}
              </span>
              {o.note && <span className="needle__note">{o.note}</span>}
            </label>
          );
        })}
      </div>

      {config.photoUrl && (
        <figure className="needle__photo">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={imageUrl(config.photoUrl, { width: 720 })} alt="The needle sizes side by side" loading="lazy" decoding="async" />
          <figcaption>Actual needles, side by side</figcaption>
        </figure>
      )}
      {invalid && <p className="needle__error" role="alert">Please choose a needle size.</p>}
    </fieldset>
  );
}

/** One syringe tip + needle, drawn on a shared mm ruler so lengths compare truthfully. */
export function NeedleDrawing({ lengthMm, rulerMm }: { lengthMm: number; rulerMm: number }) {
  const needlePx = lengthMm * PX_PER_MM;
  const width = BARREL_W + HUB_W + rulerMm * PX_PER_MM + 12;
  const x0 = BARREL_W + HUB_W; // where the needle starts
  const ticks = Array.from({ length: rulerMm + 1 }, (_, mm) => mm);

  return (
    <svg
      className="needle__svg"
      viewBox={`0 0 ${width} 64`}
      role="img"
      aria-label={`Needle ${lengthMm} millimetres long, drawn to scale`}
    >
      {/* syringe barrel + hub */}
      <rect x="2" y="16" width={BARREL_W} height="20" rx="4" className="needle__barrel" />
      <path d={`M${BARREL_W + 2} 19 L${x0} 23.5 L${x0} 28.5 L${BARREL_W + 2} 33 Z`} className="needle__hub" />
      {/* the needle */}
      <line x1={x0} y1="26" x2={x0 + needlePx} y2="26" className="needle__shaft" />
      <path d={`M${x0 + needlePx} 24.6 L${x0 + needlePx + 5} 26 L${x0 + needlePx} 27.4 Z`} className="needle__tip" />
      {/* length bracket */}
      <line x1={x0} y1="40" x2={x0 + needlePx} y2="40" className="needle__bracket" />
      {/* ruler */}
      {ticks.map((mm) => {
        const x = x0 + mm * PX_PER_MM;
        const major = mm % 5 === 0;
        return (
          <g key={mm}>
            <line x1={x} y1="48" x2={x} y2={major ? 56 : 52} className="needle__tick" />
            {major && (
              <text x={x} y="63" textAnchor="middle" className="needle__tick-label">{mm}</text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
