// A single worker keeps Python and registered fonts warm between renders.
let worker: Worker | undefined;

export function renderInBrowser(payload: string, signal: AbortSignal): Promise<Response> {
  return new Promise((resolve, reject) => {
    if (new TextEncoder().encode(payload).length > 1_000_000) {
      throw new Error("The document exceeds the 1 MB limit.");
    }
    signal.throwIfAborted();
    const active = worker ??= new Worker("/render-worker.js");
    const timer = setTimeout(() => fail("The PDF took too long to render."), 120_000);
    function cleanup() {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      active.onmessage = active.onerror = null;
    }
    function fail(message: string) {
      cleanup();
      active.terminate();
      worker = undefined;
      reject(new Error(message));
    }
    function abort() {
      fail("Rendering cancelled.");
    }
    signal.addEventListener("abort", abort, { once: true });
    active.onerror = () => fail("Could not start the browser renderer.");
    active.onmessage = ({ data }) => {
      if (data.error) return fail(data.error);
      cleanup();
      resolve(new Response(data.bytes, { headers: {
        "content-type": "application/pdf", "x-page-count": String(data.pages),
      } }));
    };
    active.postMessage(payload);
  });
}
