import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright-core";

const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage();
  let posts = 0;
  page.on("request", request => {
    if (request.method() === "POST" && request.url().endsWith("/api/render")) posts++;
  });
  await page.route("https://example.org/test.png", route => route.fulfill({
    contentType: "image/png", headers: { "Access-Control-Allow-Origin": "*" },
    body: execFileSync(".venv/bin/python", ["-c",
      "import sys; from PIL import Image; Image.new('RGB',(120,80),'red').save(sys.stdout.buffer,'PNG')"]),
  }));
  await page.goto(process.env.QUARTER_TEST_URL || "http://127.0.0.1:3000");
  const download = page.getByText("Download PDF", { exact: true });
  const error = page.locator(".print-actions .error");
  async function generate() {
    await page.locator(".generate-button").click();
    await download.or(error).waitFor();
    if (await error.isVisible()) throw new Error(await error.innerText());
    return download.evaluate(async link => {
      const blob = await (await fetch(link.href)).blob();
      return new Promise(resolve => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(",")[1]);
        reader.readAsDataURL(blob);
      });
    });
  }

  const markdown = ("## Heading\n\nSome **bold** and *italic* writing. " +
    "An extraordinarily complicated international conversation. ".repeat(18) + "\n\n").repeat(12) +
    "|A|B|\n|---|---|\n|1|2|\n\nTest[^1]\n\n[^1]: Note.";
  await page.locator("textarea").fill(markdown);
  await page.locator("#document-title").fill("Demo");
  const sans = await generate();
  await page.getByText("Display", { exact: true }).click();
  await page.locator("#page-size").selectOption("half-letter");
  await page.getByRole("button", { name: "Serif", exact: true }).click();
  const serif = await generate();
  assert.equal(posts, 0);
  await page.locator("#renderer").selectOption("server");
  const nativeSerif = await generate();
  await page.locator("#page-size").selectOption("letter");
  await page.getByRole("button", { name: "Sans", exact: true }).click();
  const nativeSans = await generate();
  assert.equal(posts, 2);
  execFileSync(".venv/bin/python", ["-c", `
import base64, io, json, sys
from pypdf import PdfReader
for pair in json.load(sys.stdin):
    a, b = [PdfReader(io.BytesIO(base64.b64decode(pdf))) for pdf in pair]
    assert len(a.pages) == len(b.pages) > 1
    for p, q in zip(a.pages, b.pages):
        assert p.extract_text() == q.extract_text()
        assert p.get_contents().get_data() == q.get_contents().get_data()
    print(f"Matched {len(a.pages)} pages")
`], { input: JSON.stringify([[sans, nativeSans], [serif, nativeSerif]]), stdio: ["pipe", "inherit", "inherit"] });

  await page.locator("#renderer").selectOption("browser");
  await page.getByText("Content", { exact: true }).click();
  await page.locator("textarea").fill("![Figure](https://example.org/test.png)\n\nCaption: Example");
  const figure = await generate();
  assert.ok(Buffer.from(figure, "base64").includes("/Subtype /Image"));
  await page.locator("textarea").fill("![Invalid](file:///missing.png)");
  await page.locator(".generate-button").click();
  await error.waitFor();
  assert.equal(posts, 2);
  console.log("Browser image and no-fallback checks passed.");
} finally {
  await browser.close();
}
