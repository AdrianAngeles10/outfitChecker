"use client";
import type Konva from "konva";
import { useEffect, useRef, useState, type RefObject } from "react";
import { Image as KImage, Layer, Rect, Stage, Transformer } from "react-konva";
import { STAGE, type OutfitItem } from "@/lib/outfit";

type Patch = Partial<OutfitItem>;

function Garment({ item, onSelect, onChange }: { item: OutfitItem; onSelect: () => void; onChange: (p: Patch) => void }) {
  const [img, setImg] = useState<HTMLImageElement>();
  const src = item.useCutout && item.cutout ? item.cutout : item.original;
  useEffect(() => {
    const el = new window.Image();
    el.onload = () => setImg(el);
    el.src = src;
    return () => { el.onload = null; };
  }, [src]);
  const height = item.width * item.aspect;
  return (
    <KImage
      id={item.id}
      name="garment"
      image={img}
      x={item.x}
      y={item.y}
      offsetX={item.width / 2}
      offsetY={height / 2}
      width={item.width}
      height={height}
      rotation={item.rotation}
      draggable
      onMouseDown={onSelect}
      onTouchStart={onSelect}
      onDragEnd={(e) => onChange({
        x: Math.min(STAGE.width, Math.max(0, e.target.x())),
        y: Math.min(STAGE.height, Math.max(0, e.target.y())),
      })}
      onTransformEnd={(e) => {
        const n = e.target;
        const width = item.width * n.scaleX();
        n.scale({ x: 1, y: 1 });
        onChange({ x: n.x(), y: n.y(), rotation: n.rotation(), width });
      }}
    />
  );
}

export default function OutfitCanvas({ items, selected, onSelect, onChange, stageRef }: {
  items: OutfitItem[];
  selected: string | null;
  onSelect: (id: string | null) => void;
  onChange: (id: string, p: Patch) => void;
  stageRef: RefObject<Konva.Stage | null>;
}) {
  const box = useRef<HTMLDivElement>(null);
  const tr = useRef<Konva.Transformer>(null);
  const [scale, setScale] = useState(0);

  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setScale(e.contentRect.width / STAGE.width));
    ro.observe(box.current!);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const node = selected && stageRef.current?.findOne("#" + selected);
    tr.current?.nodes(node ? [node] : []);
  }, [selected, items, scale, stageRef]);

  return (
    <div ref={box} className="canvas-fit">
      {scale > 0 && (
        <Stage
          ref={stageRef}
          width={STAGE.width * scale}
          height={STAGE.height * scale}
          scale={{ x: scale, y: scale }}
          onMouseDown={(e) => !e.target.hasName("garment") && !e.target.getParent()?.hasName("handles") && onSelect(null)}
          onTouchStart={(e) => !e.target.hasName("garment") && !e.target.getParent()?.hasName("handles") && onSelect(null)}
        >
          <Layer>
            <Rect name="backdrop" width={STAGE.width} height={STAGE.height} fill="#ffffff" />
            {items.map((i) => (
              <Garment key={i.id} item={i} onSelect={() => onSelect(i.id)} onChange={(p) => onChange(i.id, p)} />
            ))}
            <Transformer
              ref={tr}
              name="handles"
              enabledAnchors={["top-left", "top-right", "bottom-left", "bottom-right"]}
              keepRatio
              flipEnabled={false}
              rotationSnaps={[0, 90, 180, 270]}
              anchorSize={14}
              anchorCornerRadius={7}
              anchorStroke="#22345c"
              anchorFill="#ffffff"
              borderStroke="#22345c"
              borderDash={[7, 5]}
              boundBoxFunc={(a, b) => (Math.abs(b.width) < 30 || Math.abs(b.height) < 30 ? a : b)}
            />
          </Layer>
        </Stage>
      )}
    </div>
  );
}
