"use client";
import { get, set } from "idb-keyval";
import type Konva from "konva";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, explain, fetchPhoto, fetchProduct } from "@/lib/api";
import { guessKind, KINDS, type Kind } from "@/lib/kinds";
import { findLinks, money, placeItem, STAGE, totals, type OutfitItem } from "@/lib/outfit";
import { cutPiece, loadImage, openPhoto, type Box } from "@/lib/photo";
import { watchDownload } from "@/lib/segment";
import { storeName } from "@/lib/stores";
import type { ErrorCode } from "@/lib/types";
import PiecePicker from "./PiecePicker";

const OutfitCanvas = dynamic(() => import("./OutfitCanvas"), { ssr: false });
const SAVE_KEY = "outfit-v1";
const PARALLEL = 3;

type Pending = { id: string; url: string; store: string; error: string | null };
type Facts = Pick<OutfitItem, "name" | "store" | "url" | "price" | "currency" | "photos">;
/** A photo waiting for the person to say which piece they want from it. */
type Waiting = { id: string; src: string; facts: Facts; replaces: string | null };
type Cutting = { id: string; noun: string };
const newId = () => "g" + Math.random().toString(36).slice(2, 11);
const safeStore = (url: string) => { try { return storeName(url); } catch { return "This site"; } };

export default function Studio() {
  const [items, setItems] = useState<OutfitItem[]>([]);
  const [pending, setPending] = useState<Pending[]>([]);
  const [waiting, setWaiting] = useState<Waiting[]>([]);
  const [cutting, setCutting] = useState<Cutting[]>([]);
  const [download, setDownload] = useState<number | null>(null);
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
    watchDownload((v) => setDownload(v < 1 ? v : null));
    return () => watchDownload(null);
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

  /** Cuts a piece out, then adds it or updates the item it came from. */
  const cut = useCallback(async (w: Waiting, kind: Kind, box: Box | null, extra: Partial<OutfitItem> = {}) => {
    const job = { id: newId(), noun: KINDS[kind].noun };
    setCutting((all) => [...all, job]);
    try {
      const piece = await cutPiece(w.src, kind, box);
      const { facts } = w;
      const look = { kind, original: w.src, cutout: piece.cutout, useCutout: !!piece.cutout, aspect: piece.aspect };
      if (w.replaces) {
        const id = w.replaces;
        setItems((all) => all.map((i) => (i.id === id ? { ...i, ...look, ...extra, ...(i.kind === kind ? {} : placeItem(kind, piece.aspect)) } : i)));
      } else {
        const name = facts.name || KINDS[kind].noun[0].toUpperCase() + KINDS[kind].noun.slice(1);
        const id = newId();
        setItems((all) => [...all, { ...facts, ...look, ...extra, id, name, photoIndex: 0, priceIsManual: facts.price === null, ...placeItem(kind, piece.aspect) }]);
        setSelected(id);
      }
      setNotice(piece.found ? "" : `Couldn't find the ${KINDS[kind].noun} in that photo, so nothing was cropped to it. Select the item and use "Change crop" to draw a box.`);
    } catch {
      setNotice("The cutout tool couldn't start. Check your connection, then try again.");
      if (!w.replaces) setWaiting((all) => [w, ...all]);
    } finally {
      setCutting((all) => all.filter((x) => x.id !== job.id));
    }
  }, []);

  const addPhoto = useCallback(async (blob: Blob, facts: Facts) => {
    const src = await openPhoto(blob).catch(() => { throw new ApiError("bad_image"); });
    const w: Waiting = { id: newId(), src, facts, replaces: null };
    const guess = facts.photos.length ? guessKind(facts.name) : null; // a store told us the name
    if (guess) await cut(w, guess, null);
    else setWaiting((all) => [...all, w]);
  }, [cut]);

  const load = useCallback(async (p: Pending) => {
    try {
      const product = await fetchProduct(p.url);
      const { photos, ...facts } = product;
      await addPhoto(await fetchPhoto(photos[0]), { ...facts, photos });
      setPending((all) => all.filter((x) => x.id !== p.id));
    } catch (e) {
      const code: ErrorCode = e instanceof ApiError ? e.code : "unreachable";
      setPending((all) => all.map((x) => (x.id === p.id ? { ...x, error: explain(code, p.store) } : x)));
    }
  }, [addPhoto]);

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
        await addPhoto(f, {
          name: "",
          store: from?.store ?? "Added by you", url: from?.url ?? null, price: null, currency: null, photos: [],
        });
        if (from) setPending((all) => all.filter((x) => x.id !== from.id));
      } catch {
        setNotice(`Couldn't open ${f.name || "that picture"}. Use a JPG, PNG or WebP.`);
      }
    }
  }, [addPhoto]);

  /** Phones have no Ctrl+V, so the button reads the clipboard itself. */
  const pasteFor = async (from: Pending | null) => {
    try {
      for (const entry of await navigator.clipboard.read()) {
        const type = entry.types.find((t) => t.startsWith("image/"));
        if (type) return void addFiles([new File([await entry.getType(type)], "photo", { type })], from);
      }
      setNotice("No photo copied yet. On the store's page, right-click or hold the photo, choose Copy image, then come back.");
    } catch {
      setNotice("This browser won't let the button read copied photos. Press Ctrl+V instead, or upload the photo.");
    }
  };

  const remove = useCallback((id: string) => {
    setItems((all) => all.filter((i) => i.id !== id));
    setSelected((s) => (s === id ? null : s));
  }, []);

  useEffect(() => {
    const typing = (t: EventTarget | null) => t instanceof HTMLElement && !!t.closest("input, textarea");
    const onPaste = (e: ClipboardEvent) => {
      if (document.querySelector("dialog[open]")) return;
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
      const src = await openPhoto(blob!);
      await cut({ id: newId(), src, facts: item, replaces: item.id }, item.kind ?? "other", null, { photos, photoIndex: index % photos.length });
    } catch {
      setNotice(`Couldn't load another photo from ${item.store}.`);
    }
  };

  const toggleCutout = async (item: OutfitItem) => {
    const useCutout = !item.useCutout;
    const img = await loadImage(useCutout ? item.cutout! : item.original);
    change(item.id, { useCutout, aspect: img.naturalHeight / img.naturalWidth });
  };

  const savePicture = async () => {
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
      className={`studio${dropping ? " dropping" : ""}${items.length || pending.length || cutting.length ? "" : " fresh"}`}
      onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDropping(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as globalThis.Node | null)) setDropping(false); }}
      onDrop={(e) => { e.preventDefault(); setDropping(false); void addFiles([...e.dataTransfer.files]); }}
    >
      <header className="pocket">
        <h1>Outfit Checker</h1>
        <div className="add">
          <p>Copy a photo from any store, then paste it here. Pick the piece you want and the rest is cropped out.</p>
          <div className="row">
            <button type="button" className="primary" onClick={() => pasteFor(null)}>Paste photo</button>
            <button type="button" className="outline" onClick={() => pickFor(null)}>Upload photo</button>
          </div>
        </div>
        <form onSubmit={async (e) => { e.preventDefault(); if (await addLinks(draft)) setDraft(""); }}>
          <label htmlFor="link">Or try a product link. Many big stores block these.</label>
          <div className="row">
            <input id="link" type="text" inputMode="url" autoComplete="off" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="https://" />
            <button type="submit" className="outline">Add link</button>
          </div>
        </form>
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
            <p>Copy a photo from a store and press Ctrl+V, or drop a picture here.</p>
          </div>
        )}
      </section>

      <aside aria-label="Items in this outfit">
        {pending.map((p) => (
          <div key={p.id} className={p.error ? "tag failed" : "tag loading"}>
            <p className="store">{p.store}</p>
            {p.error ? (
              <>
                <p>{p.error} Copy the item&apos;s photo from the page, then paste it here.</p>
                <div className="actions">
                  <button type="button" onClick={() => pasteFor(p)}>Paste its photo</button>
                  <button type="button" onClick={() => pickFor(p)}>Upload its photo</button>
                  <a href={p.url} target="_blank" rel="noopener noreferrer">Open page</a>
                  <button type="button" onClick={() => { setPending((all) => all.map((x) => (x.id === p.id ? { ...x, error: null } : x))); void load(p); }}>Try again</button>
                  <button type="button" onClick={() => setPending((all) => all.filter((x) => x.id !== p.id))}>Dismiss</button>
                </div>
              </>
            ) : <p>Getting this item</p>}
          </div>
        ))}

        {cutting.map((c) => (
          <div key={c.id} className="tag loading">
            <p>{download === null ? `Cutting out the ${c.noun}` : `Getting the cutout tool, first time only: ${Math.round(download * 100)}%`}</p>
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
                    <button type="button" onClick={() => setWaiting((all) => [...all, { id: newId(), src: i.original, facts: i, replaces: i.id }])}>Change crop</button>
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
            <button type="button" className="primary" onClick={savePicture}>Download picture</button>
          </div>
        )}
      </aside>

      {waiting[0] && (
        <PiecePicker
          key={waiting[0].id}
          src={waiting[0].src}
          onPick={(kind, box) => { const w = waiting[0]; setWaiting((all) => all.slice(1)); void cut(w, kind, box); }}
          onCancel={() => setWaiting((all) => all.slice(1))}
        />
      )}
    </main>
  );
}
