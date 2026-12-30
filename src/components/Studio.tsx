"use client";
import { get, set } from "idb-keyval";
import type Konva from "konva";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, explain, fetchPhoto, fetchProduct } from "@/lib/api";
import { findLinks, money, placeItem, STAGE, totals, type OutfitItem } from "@/lib/outfit";
import { readPhoto } from "@/lib/photo";
import { storeName } from "@/lib/stores";
import type { ErrorCode } from "@/lib/types";

const OutfitCanvas = dynamic(() => import("./OutfitCanvas"), { ssr: false });
const SAVE_KEY = "outfit-v1";
const PARALLEL = 3;

type Pending = { id: string; url: string; store: string; error: string | null };
const newId = () => "g" + Math.random().toString(36).slice(2, 11);
const safeStore = (url: string) => { try { return storeName(url); } catch { return "This site"; } };

export default function Studio() {
  const [items, setItems] = useState<OutfitItem[]>([]);
  const [pending, setPending] = useState<Pending[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [notice, setNotice] = useState("");
  const [ready, setReady] = useState(false);
  const [dropping, setDropping] = useState(false);
  const stageRef = useRef<Konva.Stage>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const fileFor = useRef<Pending | null>(null);

  useEffect(() => {
    let stale = false; // React runs effects twice in development
    get<OutfitItem[]>(SAVE_KEY)
      .catch(() => undefined)
      .then((saved) => {
        if (stale) return;
        if (saved?.length) setItems((now) => [...saved, ...now]);
        setReady(true);
      });
    return () => { stale = true; };
  }, []);

  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => {
      set(SAVE_KEY, items).catch(() => setNotice("This browser isn't saving your outfit. Download it before you leave."));
    }, 300);
    return () => clearTimeout(t);
  }, [items, ready]);

  const change = useCallback((id: string, p: Partial<OutfitItem>) => {
    setItems((all) => all.map((i) => (i.id === id ? { ...i, ...p } : i)));
  }, []);

  const addItem = useCallback(async (blob: Blob, info: Pick<OutfitItem, "name" | "store" | "url" | "price" | "currency" | "photos">) => {
    const p = await readPhoto(blob).catch(() => { throw new ApiError("bad_image"); });
    const aspect = p.cutout ? p.cutoutAspect : p.originalAspect;
    const id = newId();
    setItems((all) => [...all, {
      ...info, id, photoIndex: 0, priceIsManual: info.price === null,
      original: p.original, cutout: p.cutout, useCutout: !!p.cutout, aspect,
      ...placeItem(info.name, aspect, all.length),
    }]);
    setSelected(id);
  }, []);

  const load = useCallback(async (p: Pending) => {
    try {
      const product = await fetchProduct(p.url);
      const { photos, ...facts } = product;
      await addItem(await fetchPhoto(photos[0]), { ...facts, photos });
      setPending((all) => all.filter((x) => x.id !== p.id));
    } catch (e) {
      const code: ErrorCode = e instanceof ApiError ? e.code : "unreachable";
      setPending((all) => all.map((x) => (x.id === p.id ? { ...x, error: explain(code, p.store) } : x)));
    }
  }, [addItem]);

  const addLinks = useCallback(async (text: string) => {
    const links = findLinks(text);
    if (!links.length) {
      setNotice("Paste a full product link, starting with https://");
      return false;
    }
    setNotice("");
    const queue = links.map((url) => ({ id: newId(), url, store: safeStore(url), error: null }));
    setPending((all) => [...all, ...queue]);
    const todo = [...queue];
    const worker = async () => { for (let n = todo.shift(); n; n = todo.shift()) await load(n); };
    void Promise.all(Array.from({ length: PARALLEL }, worker));
    return true;
  }, [load]);

  const addFiles = useCallback(async (files: Iterable<File>, from: Pending | null = null) => {
    setNotice("");
    for (const f of files) {
      try {
        if (!f.type.startsWith("image/")) throw new Error();
        await addItem(f, {
          name: from ? `${from.store} item` : "Your photo",
          store: from?.store ?? "Added by you", url: from?.url ?? null, price: null, currency: null, photos: [],
        });
        if (from) setPending((all) => all.filter((x) => x.id !== from.id));
      } catch {
        setNotice(`Couldn't open ${f.name || "that picture"}. Use a JPG, PNG or WebP.`);
      }
    }
  }, [addItem]);

  const remove = useCallback((id: string) => {
    setItems((all) => all.filter((i) => i.id !== id));
    setSelected((s) => (s === id ? null : s));
  }, []);

  useEffect(() => {
    const typing = (t: EventTarget | null) => t instanceof HTMLElement && !!t.closest("input, textarea");
    const onPaste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith("image/"));
      if (files.length) { e.preventDefault(); void addFiles(files); }
      else if (!typing(e.target)) void addLinks(e.clipboardData?.getData("text") ?? "");
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [addFiles, addLinks]);

  const onCanvasKey = (e: React.KeyboardEvent) => {
    const item = items.find((i) => i.id === selected);
    if (!item) return;
    const step = e.shiftKey ? 40 : 8;
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (moves[e.key]) {
      e.preventDefault();
      const [dx, dy] = moves[e.key];
      change(item.id, { x: Math.min(STAGE.width, Math.max(0, item.x + dx)), y: Math.min(STAGE.height, Math.max(0, item.y + dy)) });
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      remove(item.id);
    } else if (e.key === "Escape") setSelected(null);
  };

  const restack = (id: string, by: 1 | -1) => setItems((all) => {
    const from = all.findIndex((i) => i.id === id);
    const to = from + by;
    if (to < 0 || to >= all.length) return all;
    const next = [...all];
    [next[from], next[to]] = [next[to], next[from]];
    return next;
  });

  const nextPhoto = async (item: OutfitItem) => {
    const index = (item.photoIndex + 1) % item.photos.length;
    try {
      let photos = item.photos;
      let blob = await fetchPhoto(photos[index]).catch(() => null);
      if (!blob && item.url) { // photo addresses stop working when the server restarts
        photos = (await fetchProduct(item.url)).photos;
        blob = await fetchPhoto(photos[index % photos.length]);
      }
      const p = await readPhoto(blob!);
      const useCutout = !!p.cutout;
      change(item.id, { photos, photoIndex: index % photos.length, original: p.original, cutout: p.cutout, useCutout, aspect: useCutout ? p.cutoutAspect : p.originalAspect });
      setNotice("");
    } catch {
      setNotice(`Couldn't load another photo from ${item.store}.`);
    }
  };

  const toggleCutout = async (item: OutfitItem) => {
    const useCutout = !item.useCutout;
    const img = new Image();
    img.src = useCutout ? item.cutout! : item.original;
    await img.decode();
    change(item.id, { useCutout, aspect: img.naturalHeight / img.naturalWidth });
  };

  const download = async () => {
    const stage = stageRef.current;
    if (!stage) return;
    const handles = stage.findOne(".handles");
    handles?.hide();
    const data = stage.toDataURL({ pixelRatio: (STAGE.width * 2) / stage.width(), mimeType: "image/png" });
    handles?.show();
    const a = document.createElement("a");
    a.href = data;
    a.download = "outfit.png";
    a.click();
  };

  const pickFor = (p: Pending | null) => { fileFor.current = p; fileRef.current?.click(); };
  const sums = totals(items);
  const unpriced = items.filter((i) => i.price === null).length;
  const defaultCurrency = items.find((i) => i.currency)?.currency ?? null;
  const front = [...items].reverse();

  return (
    <main
      className={`studio${dropping ? " dropping" : ""}${items.length || pending.length ? "" : " fresh"}`}
      onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDropping(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as globalThis.Node | null)) setDropping(false); }}
      onDrop={(e) => { e.preventDefault(); setDropping(false); void addFiles([...e.dataTransfer.files]); }}
    >
      <header className="pocket">
        <h1>Outfit Checker</h1>
        <form onSubmit={async (e) => { e.preventDefault(); if (await addLinks(draft)) setDraft(""); }}>
          <label htmlFor="link">Paste links to clothes from any store</label>
          <div className="row">
            <input id="link" type="text" inputMode="url" autoComplete="off" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="https://www.zara.com/..." />
            <button type="submit" className="primary">Add to outfit</button>
          </div>
        </form>
        <button type="button" className="quiet" onClick={() => pickFor(null)}>Add a photo</button>
        <input ref={fileRef} type="file" accept="image/*" multiple hidden aria-label="Choose photos" onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          void addFiles(files, fileFor.current);
        }} />
      </header>

      <p className="notice" role="status">{notice}</p>

      <section className="board" aria-label="Your outfit. Arrow keys move the selected item, Delete removes it." tabIndex={0} onKeyDown={onCanvasKey}>
        <OutfitCanvas items={items} selected={selected} onSelect={setSelected} onChange={change} stageRef={stageRef} />
        {ready && !items.length && (
          <div className="empty">
            <p>Lay your outfit out here</p>
            <p>Paste a link above, or drop in a photo of something you own.</p>
          </div>
        )}
      </section>

      <aside aria-label="Items in this outfit">
        {pending.map((p) => (
          <div key={p.id} className={p.error ? "tag failed" : "tag loading"}>
            <p className="store">{p.store}</p>
            {p.error ? (
              <>
                <p>{p.error} Save or screenshot the item&apos;s photo, then add it here.</p>
                <div className="actions">
                  <button type="button" onClick={() => pickFor(p)}>Add its photo</button>
                  <a href={p.url} target="_blank" rel="noopener noreferrer">Open page</a>
                  <button type="button" onClick={() => { setPending((all) => all.map((x) => (x.id === p.id ? { ...x, error: null } : x))); void load(p); }}>Try again</button>
                  <button type="button" onClick={() => setPending((all) => all.filter((x) => x.id !== p.id))}>Dismiss</button>
                </div>
              </>
            ) : <p>Getting this item</p>}
          </div>
        ))}

        <ul>
          {front.map((i, n) => (
            <li key={i.id} className={i.id === selected ? "tag selected" : "tag"}>
              <button type="button" className="summary" aria-pressed={i.id === selected} onClick={() => setSelected(i.id === selected ? null : i.id)}>
                <img src={i.cutout ?? i.original} alt="" />
                <span><span className="store">{i.store}</span><span className="name">{i.name}</span></span>
                <span className="price">{i.price === null ? "No price" : money(i.price, i.currency)}</span>
              </button>
              {i.id === selected && (
                <>
                  {i.priceIsManual && (
                    <div className="edit">
                      <label>Name<input value={i.name} onChange={(e) => change(i.id, { name: e.target.value })} /></label>
                      <label>Price<input type="number" min="0" step="0.01" value={i.price ?? ""} onChange={(e) => change(i.id, { price: e.target.value === "" ? null : Math.max(0, Number(e.target.value)), currency: i.currency ?? defaultCurrency })} /></label>
                    </div>
                  )}
                  <div className="actions">
                    <button type="button" disabled={n === 0} onClick={() => restack(i.id, 1)}>Bring forward</button>
                    <button type="button" disabled={n === front.length - 1} onClick={() => restack(i.id, -1)}>Send back</button>
                    {i.photos.length > 1 && <button type="button" onClick={() => nextPhoto(i)}>Next photo ({i.photoIndex + 1} of {i.photos.length})</button>}
                    {i.cutout && <button type="button" onClick={() => toggleCutout(i)}>{i.useCutout ? "Show background" : "Hide background"}</button>}
                    {i.url && <a href={i.url} target="_blank" rel="noopener noreferrer">Open in store</a>}
                    <button type="button" onClick={() => remove(i.id)}>Remove</button>
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>

        {items.length > 0 && (
          <div className="total">
            <p>Total</p>
            <p className="sum">{sums.length ? sums.map((s) => money(s.sum, s.currency)).join(" + ") : "No prices yet"}</p>
            {unpriced > 0 && sums.length > 0 && <p className="note">Not counting {unpriced} {unpriced === 1 ? "item" : "items"} without a price</p>}
            <button type="button" className="primary" onClick={download}>Download picture</button>
          </div>
        )}
      </aside>
    </main>
  );
}
