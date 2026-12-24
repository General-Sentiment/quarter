"use client";

import { CSSProperties, FormEvent, KeyboardEvent, PointerEvent, useEffect, useRef, useState } from "react";

import { renderInBrowser } from "@/lib/browser-render";
import { normalizeArticleUrl } from "@/lib/article-url";
import { PdfPreview } from "./PdfPreview";

type PageSize = "letter" | "a4" | "half-letter";
type Typeface = "sans" | "serif";
type OpenSection = "content" | "display" | null;
const PAPER_LABELS: Record<PageSize, string> = {
  letter: "Letter — 8.5 × 11 in", a4: "A4 — 210 × 297 mm", "half-letter": "Half Letter — 5.5 × 8.5 in",
};
const DESKTOP_DOWNLOAD_URL = "https://github.com/General-Sentiment/quarter/releases/download/main-latest/Quarter-macOS.dmg";
const DEFAULT_SIDEBAR_WIDTH = 336;
const MIN_SIDEBAR_WIDTH = 280;
const MAX_SIDEBAR_WIDTH = 640;

export function JournalApp({ showDesktopDownload = false }: { showDesktopDownload?: boolean }) {
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [markdown, setMarkdown] = useState("");
  const [url, setUrl] = useState("");
  const [typeface, setTypeface] = useState<Typeface>("sans");
  const [pageSize, setPageSize] = useState<PageSize>("letter");
  const [startOnRight, setStartOnRight] = useState(true);
  const [duplex, setDuplex] = useState(true);
  const [grayscale, setGrayscale] = useState(true);
  const [midpoint, setMidpoint] = useState(1.08);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [local, setLocal] = useState(showDesktopDownload);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [openSection, setOpenSection] = useState<OpenSection>("content");
  const [sidebarWidth, setSidebarWidth] = useState(DEFAULT_SIDEBAR_WIDTH);
  const [pdf, setPdf] = useState<{ url: string; pages: number; key: string; title: string }>();
  const activeRequest = useRef<AbortController | null>(null);
  const pdfUrl = useRef<string | null>(null);
  const resizeStart = useRef<{ pointerId: number; x: number; width: number } | null>(null);
  const settings = { title, author, markdown, pageSize, typeface, startOnRight, duplex, grayscale, midpoint };
  const currentKey = JSON.stringify({ ...settings, local });
  const stale = Boolean(pdf && pdf.key !== currentKey);

  useEffect(() => () => {
    activeRequest.current?.abort();
    if (pdfUrl.current) URL.revokeObjectURL(pdfUrl.current);
    document.body.classList.remove("is-resizing-sidebar");
  }, []);

  function clampSidebarWidth(width: number) {
    const viewportMaximum = typeof window === "undefined" ? MAX_SIDEBAR_WIDTH : window.innerWidth - 320;
    return Math.min(Math.max(width, MIN_SIDEBAR_WIDTH), Math.max(MIN_SIDEBAR_WIDTH, Math.min(MAX_SIDEBAR_WIDTH, viewportMaximum)));
  }

  function startSidebarResize(event: PointerEvent<HTMLDivElement>) {
    resizeStart.current = { pointerId: event.pointerId, x: event.clientX, width: sidebarWidth };
    event.currentTarget.setPointerCapture(event.pointerId);
    document.body.classList.add("is-resizing-sidebar");
  }

  function moveSidebarResize(event: PointerEvent<HTMLDivElement>) {
    const start = resizeStart.current;
    if (!start || start.pointerId !== event.pointerId) return;
    setSidebarWidth(clampSidebarWidth(start.width + event.clientX - start.x));
  }

  function stopSidebarResize(event: PointerEvent<HTMLDivElement>) {
    if (resizeStart.current?.pointerId !== event.pointerId) return;
    resizeStart.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    document.body.classList.remove("is-resizing-sidebar");
  }

  function resizeSidebarWithKeyboard(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      setSidebarWidth((width) => clampSidebarWidth(width + (event.key === "ArrowLeft" ? -16 : 16)));
    } else if (event.key === "Home") {
      event.preventDefault();
      setSidebarWidth(DEFAULT_SIDEBAR_WIDTH);
    }
  }

  async function generatePreview(overrides?: { title: string; author: string; markdown: string }) {
    activeRequest.current?.abort();
    const controller = new AbortController();
    activeRequest.current = controller;
    setSaving(true); setSaveError("");
    const payload = { ...settings, ...overrides };
    try {
      const response = local
        ? await renderInBrowser(JSON.stringify(payload), controller.signal)
        : await fetch("/api/render", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload), signal: controller.signal });
      if (!response.ok) throw new Error((await response.json()).error || "Could not generate the PDF.");
      const blob = await response.blob();
      if (controller.signal.aborted) return;
      const nextUrl = URL.createObjectURL(blob);
      const previousUrl = pdfUrl.current;
      pdfUrl.current = nextUrl;
      setPdf({ url: nextUrl, pages: Number(response.headers.get("x-page-count")), key: JSON.stringify({ ...payload, local }), title: payload.title });
      if (previousUrl) URL.revokeObjectURL(previousUrl);
      return { url: nextUrl, title: payload.title };
    } catch (caught) {
      if (!controller.signal.aborted) setSaveError(caught instanceof Error ? caught.message : "Could not generate the PDF.");
    } finally {
      if (activeRequest.current === controller) setSaving(false);
    }
  }

  async function importUrl(event: FormEvent) {
    event.preventDefault(); setLoading(true); setError("");
    try {
      const normalizedUrl = normalizeArticleUrl(url);
      setUrl(normalizedUrl);
      const response = await fetch("/api/extract", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: normalizedUrl }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not import that page.");
      const document = { title: result.title || "", author: result.author || "", markdown: result.markdown };
      setTitle(document.title); setAuthor(document.author); setMarkdown(document.markdown);
      await generatePreview(document);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Could not import that page."); }
    finally { setLoading(false); }
  }

  return (
    <main className="app-shell">
      <section className="workspace" style={{ "--sidebar-width": `${sidebarWidth}px` } as CSSProperties}>
        <aside className="controls" aria-label="Document controls">
          <div className="controls-scroll">
            <details className="control-section" open={openSection === "content"}>
              <summary onClick={(event) => { event.preventDefault(); setOpenSection((section) => section === "content" ? null : "content"); }}><h2>Content</h2></summary>
              <div className="control-section-body">
                <div className="metadata-fields">
                  <label htmlFor="document-title">Title</label>
                  <input
                    id="document-title"
                    type="text"
                    value={title}
                    onInput={(event) => setTitle(event.currentTarget.value)}
                  />

                  <label htmlFor="document-author">Author</label>
                  <input
                    id="document-author"
                    type="text"
                    value={author}
                    onInput={(event) => setAuthor(event.currentTarget.value)}
                  />
                </div>

                <label htmlFor="markdown">Markdown</label>
                <textarea
                  id="markdown"
                  value={markdown}
                  onInput={(event) => setMarkdown(event.currentTarget.value)}
                  spellCheck="true"
                />
              </div>
            </details>

            <details className="control-section" open={openSection === "display"}>
              <summary onClick={(event) => { event.preventDefault(); setOpenSection((section) => section === "display" ? null : "display"); }}><h2>Display</h2></summary>
              <div className="control-section-body">
                <fieldset className="display-field">
                  <legend>Typeface</legend>
                  <div className="segmented">
                    <button type="button" aria-pressed={typeface === "sans"} onClick={() => setTypeface("sans")}>Sans</button>
                    <button type="button" className="alegreya" aria-pressed={typeface === "serif"} onClick={() => setTypeface("serif")}>Serif</button>
                  </div>
                </fieldset>

                <div className="display-field">
                  <label htmlFor="page-size">Page size</label>
                  <select id="page-size" value={pageSize} onChange={(event) => setPageSize(event.target.value as PageSize)}>
                    {Object.entries(PAPER_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </div>

                {showDesktopDownload && (
                  <div className="display-field">
                    <label htmlFor="renderer">Generate PDF</label>
                    <select id="renderer" value={local ? "browser" : "server"} disabled={saving}
                      onChange={(event) => setLocal(event.target.value === "browser")}>
                      <option value="browser">In this browser</option>
                      <option value="server">On the server</option>
                    </select>
                  </div>
                )}
                <div className="display-options">
                  <div className="display-option">
                    <label className="check-row"><input type="checkbox" checked={startOnRight} onChange={(event) => setStartOnRight(event.target.checked)} /> Start text in right column</label>
                  </div>
                  <div className="display-option">
                    <label className="check-row"><input type="checkbox" checked={duplex} onChange={(event) => setDuplex(event.target.checked)} /> Double-sided</label>
                    {duplex && <p className="note">Print double-sided, flip on the long edge, and use actual size.</p>}
                  </div>
                  <div className="display-option">
                    <label className="check-row"><input type="checkbox" checked={grayscale} onChange={(event) => setGrayscale(event.target.checked)} /> Grayscale images</label>
                    {grayscale && (
                      <div className="range-field">
                        <label htmlFor="midpoint">Image midpoint <output>{midpoint.toFixed(2)}</output></label>
                        <input id="midpoint" type="range" min="0.85" max="1.35" step="0.01" value={midpoint} onChange={(event) => setMidpoint(Number(event.target.value))} />
                        <span>Higher values lift the midtones for laser printing.</span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </details>
          </div>
          <div className="print-actions">
            {showDesktopDownload && (
              <a
                className="desktop-download-button"
                href={DESKTOP_DOWNLOAD_URL}
                aria-label="Download the latest Quarter app for Apple silicon macOS"
              >
                Download Mac App
              </a>
            )}
            {saveError && <p className="error" role="alert">{saveError}</p>}
            {(!pdf || stale) && (
              <button className="generate-button" type="button" onClick={() => void generatePreview()} disabled={saving || loading || !markdown.trim()}>
                {saving && <span className="inline-progress" aria-hidden="true" />}
                {saving ? "Generating PDF…" : "Generate PDF"}
              </button>
            )}
            {pdf && !stale && (
              <a className="print-button" href={pdf.url} download={`${pdf.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "journal"}.pdf`}>Download PDF</a>
            )}
          </div>
        </aside>
        <div
          className="sidebar-resizer"
          role="separator"
          aria-label="Resize sidebar"
          aria-orientation="vertical"
          aria-valuemin={MIN_SIDEBAR_WIDTH}
          aria-valuemax={MAX_SIDEBAR_WIDTH}
          aria-valuenow={sidebarWidth}
          tabIndex={0}
          onPointerDown={startSidebarResize}
          onPointerMove={moveSidebarResize}
          onPointerUp={stopSidebarResize}
          onPointerCancel={stopSidebarResize}
          onDoubleClick={() => setSidebarWidth(DEFAULT_SIDEBAR_WIDTH)}
          onKeyDown={resizeSidebarWithKeyboard}
        />
        <section className="preview-region" aria-label="PDF preview" aria-busy={saving}>
          {pdf ? (
            <PdfPreview key={pdf.url} url={pdf.url} />
          ) : (
            <div className="preview-empty">
              <form className="preview-import" onSubmit={importUrl}>
                <h2>Fetch content from a URL</h2>
                <p>Enter an article URL to fetch its title, author, images, and body into the Content fields.</p>
                <label htmlFor="article-url">Article URL</label>
                <div className="preview-import-fields">
                  <input id="article-url" type="url" value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://example.com/article" required />
                  <button type="submit" disabled={loading}>{loading ? "Fetching…" : "Fetch content"}</button>
                </div>
                {error && <p className="error" role="alert">{error}</p>}
              </form>
            </div>
          )}
        </section>
      </section>
    </main>
  );
}
