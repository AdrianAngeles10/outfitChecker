"use client";
import { useEffect, useRef, useState } from "react";
import { KINDS, type Kind } from "@/lib/kinds";
import type { Box } from "@/lib/photo";
import { warmUp } from "@/lib/segment";

const clamp = (v: number) => Math.min(1, Math.max(0, v));

/** Asks which piece the person wants from a photo. Pieces the model can't
 *  recognise (shoes, bags, hats) get a second step: draw a box around it. */
export default function PiecePicker({ src, onPick, onCancel }: {
  src: string;
  onPick: (kind: Kind, box: Box | null) => void;
  onCancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const [boxFor, setBoxFor] = useState<Kind | null>(null);
  const [box, setBox] = useState<Box | null>(null);

  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
    warmUp();
  }, []);

  const at = (e: React.PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) };
  };
  const usable = box && box.w > 0.03 && box.h > 0.03;
  const kinds = Object.keys(KINDS) as Kind[];

  return (
    <dialog ref={dialog} className="picker" aria-labelledby="picker-title" onCancel={(e) => { e.preventDefault(); onCancel(); }}>
      <div
        className={boxFor ? "photo drawing" : "photo"}
        onPointerDown={(e) => {
          if (!boxFor) return;
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          start.current = at(e);
          setBox(null);
        }}
        onPointerMove={(e) => {
          const a = start.current;
          if (!a) return;
          const b = at(e);
          setBox({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });
        }}
        onPointerUp={() => { start.current = null; }}
      >
        <img src={src} alt="The photo you added" draggable={false} />
        {box && <span className="box" style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` }} />}
      </div>

      <div className="choices">
        {boxFor ? (
          <>
            <h2 id="picker-title">Drag a box around the {KINDS[boxFor].noun}</h2>
            <p>Keep it close to the edges. A plain background inside the box gets removed.</p>
            <button type="button" className="primary" disabled={!usable} onClick={() => onPick(boxFor, box)}>Use this box</button>
            <button type="button" onClick={() => onPick(boxFor, null)}>Use the whole photo</button>
            <button type="button" onClick={() => { setBoxFor(null); setBox(null); }}>Back</button>
          </>
        ) : (
          <>
            <h2 id="picker-title">What do you want from this photo?</h2>
            <p>Everything else gets cropped out.</p>
            <div className="kinds">
              {kinds.map((k) => (
                <button key={k} type="button" onClick={() => (KINDS[k].automatic ? onPick(k, null) : setBoxFor(k))}>{KINDS[k].button}</button>
              ))}
            </div>
            <button type="button" className="plain" onClick={onCancel}>Cancel</button>
          </>
        )}
      </div>
    </dialog>
  );
}
