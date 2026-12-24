/* global loadPyodide */
const base = new URL("/wasm/", self.location.href).href;

self.fetchFigure = async function (url) {
  const response = await fetch(url, {
    credentials: "omit", referrerPolicy: "no-referrer", redirect: "error",
    signal: AbortSignal.timeout(15000),
  }).catch(() => {
    throw new Error("Cannot load a figure. Use a direct HTTPS image URL that allows cross-origin access.");
  });
  if (!response.ok) throw new Error(`Image server returned ${response.status}.`);
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 12000000) {
      await reader.cancel();
      throw new Error("Image exceeds the 12 MB limit.");
    }
    chunks.push(value);
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
};

async function initialize() {
  importScripts(base + "pyodide.js");
  const [python, archive] = await Promise.all([
    loadPyodide({ indexURL: base, packages: ["pillow"] }),
    fetch(base + "renderer.zip").then(response => response.arrayBuffer()),
  ]);
  python.unpackArchive(archive, "zip");
  python.runPython("from browser_render import render");
  return python;
}

let runtime;
self.onmessage = async ({ data }) => {
  try {
    runtime ??= initialize();
    const python = await runtime;
    python.globals.set("payload", data);
    try {
      const pages = await python.runPythonAsync("await render(payload)");
      const bytes = python.FS.readFile("result.pdf");
      self.postMessage({ pages, bytes }, [bytes.buffer]);
    } finally {
      python.globals.delete("payload");
      if (python.FS.analyzePath("result.pdf").exists) python.FS.unlink("result.pdf");
    }
  } catch (error) {
    self.postMessage({ error: error.message.trim().split("\n").at(-1) });
  }
};
