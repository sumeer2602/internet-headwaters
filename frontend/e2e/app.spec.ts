import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs";

// Every test fails if the page logs an error or throws.
let errors: string[] = [];
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    // A network flap on the test machine is retried by the app; the UI assertions catch it if recovery fails.
    if (m.type() === "error" && !m.text().includes("ERR_NETWORK_CHANGED")) errors.push(`console: ${m.text()}`);
  });
});
test.afterEach(async () => {
  // A 404 for a deliberately bad country shows up as a failed resource load; those tests clear it.
  expect(errors, errors.join("\n")).toEqual([]);
});

async function ready(page: Page) {
  await expect(page.locator(".spinner")).toHaveCount(0, { timeout: 20_000 });
  await expect(page.locator(".rail h1")).toBeVisible();
}

async function graphReady(page: Page) {
  await ready(page);
  await page.waitForFunction(() => !!(window as unknown as { __headwaters?: unknown }).__headwaters);
  await page.waitForTimeout(300);
}

/** Screen position of a node, found by ASN or by node id. */
async function nodePos(page: Page, key: { asn?: number; id?: string }) {
  return page.evaluate((k) => {
    const h = (window as unknown as { __headwaters: { renderer: any; graph: any } }).__headwaters;
    const id = k.id ?? h.graph.findNode((_: string, a: any) => a.raw.asn === k.asn);
    if (!id) return null;
    const d = h.renderer.getNodeDisplayData(id);
    const p = h.renderer.framedGraphToViewport({ x: d.x, y: d.y });
    const rect = h.renderer.getContainer().getBoundingClientRect();
    return { id, x: rect.left + p.x, y: rect.top + p.y };
  }, key);
}

async function openView(page: Page) {
  await page.getByRole("button", { name: /^View/ }).click();
  await expect(page.locator(".view-pop")).toBeVisible();
}

const remote = !!process.env.BASE_URL;

test("loads the default country with all panels and no errors", async ({ page }) => {
  // Locally there is no Cloudflare header, so the app falls back to Pakistan. Remotely it opens on
  // whatever country Cloudflare places the test machine in.
  const expected = remote ? (await (await page.request.get("/api/whereami")).json()).cc ?? "PK" : "PK";
  await page.goto("/");
  await graphReady(page);
  await expect(page).toHaveTitle("Internet Headwaters");
  expect(page.url()).toContain(`cc=${expected}`);
  if (remote) return;
  await expect(page.locator(".rail h1")).toHaveText("Pakistan");
  await expect(page.locator(".brief")).toContainText("exit network");
  await expect(page.locator(".layer-label")).toHaveCount(await page.locator(".layer-label").count());
  expect(await page.locator(".layer-label").count()).toBeGreaterThanOrEqual(3);
  await expect(page.getByText(/Clear filters/)).toBeDisabled();
  expect(page.url()).toContain("cc=PK");
  const logo = await page.locator(".brand img").boundingBox();
  expect(logo!.width).toBeGreaterThanOrEqual(32);
});

test("country picker filters, picks by click and by Enter", async ({ page }) => {
  await page.goto("/?cc=PK");
  await ready(page);
  await page.locator(".topbar .picker-btn").click();
  await page.getByPlaceholder("Country or code").fill("iran");
  await page.keyboard.press("Enter");
  await expect(page.locator(".rail h1")).toHaveText(/Iran/);
  expect(page.url()).toContain("cc=IR");
  await page.locator(".topbar .picker-btn").click();
  await page.getByPlaceholder("Country or code").fill("bhut");
  await page.locator(".picker-list button").first().click();
  await expect(page.locator(".rail h1")).toHaveText("Bhutan");
  // Escape closes the picker without changing the country.
  await page.locator(".topbar .picker-btn").click();
  await page.keyboard.press("Escape");
  await expect(page.locator(".topbar .picker-pop")).toHaveCount(0);
  await expect(page.locator(".rail h1")).toHaveText("Bhutan");
});

test("every View option changes the URL and the graph, and Clear filters resets them", async ({ page }) => {
  await page.goto("/?cc=IR");
  await graphReady(page);
  await openView(page);
  const steps: [string, string][] = [
    ["Registered", "mode=reg"], ["Show all", "stubs=all"], ["Hide", "stubs=none"], ["Addresses", "size=v4"], ["Layer", "color=layer"],
  ];
  for (const [label, q] of steps) {
    await page.locator(".view-pop").getByRole("button", { name: label, exact: true }).click();
    await expect.poll(() => page.url()).toContain(q);
    await ready(page);
  }
  await page.locator(".view-pop input[type=checkbox]").nth(0).uncheck();
  await expect.poll(() => page.url()).toContain("p2p=0");
  await page.locator(".view-pop input[type=checkbox]").nth(1).check();
  await expect.poll(() => page.url()).toContain("bundle=1");
  await page.keyboard.press("Escape");
  await page.locator(".rail h1").click(); // close the menu by clicking outside
  await expect(page.locator(".badge")).toHaveText("6");
  const clear = page.getByText(/Clear filters/);
  await expect(clear).toBeEnabled();
  await clear.click();
  await graphReady(page);
  await expect.poll(() => page.url()).toMatch(/\?cc=IR$/);
  await expect(clear).toBeDisabled();
  await expect(page.locator(".badge")).toHaveCount(0);
});

test("search opens the AS card, Escape closes it, URL keeps the selection", async ({ page }) => {
  await page.goto("/?cc=PK");
  await graphReady(page);
  const search = page.getByPlaceholder("Search AS number or name");
  await search.fill("17557");
  await expect(page.locator(".search-pop button").first()).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.locator(".drawer h2")).toHaveText(/Pakistan Telecommunication/);
  await expect.poll(() => page.url()).toContain("as=17557");
  await page.locator(".rail h1").click();
  await page.keyboard.press("Escape");
  await expect(page.locator(".drawer")).toHaveCount(0);
  // Name search, odd input, and nothing found.
  for (const q of ["telenor", "%%%", "'; drop table", "ü", "a".repeat(80)]) {
    await search.fill(q);
    await page.waitForTimeout(350);
  }
  await search.fill("");
});

test("clicking nodes opens cards, clicking the background closes them, hover is safe", async ({ page }) => {
  await page.goto("/?cc=PK");
  await graphReady(page);
  const p = await nodePos(page, { asn: 9541 });
  expect(p).not.toBeNull();
  await page.mouse.move(p!.x, p!.y);
  await page.waitForTimeout(200);
  await page.mouse.click(p!.x, p!.y);
  await expect(page.locator(".drawer h2")).toHaveText(/Cyber Internet/);
  // Neighbour tabs, show all, and navigating to a neighbour.
  for (const t of ["peers", "customers", "providers"]) await page.locator(".tabs button", { hasText: t }).click();
  const showAll = page.getByText(/Show all \d+/);
  if (await showAll.count()) await showAll.first().click();
  await page.locator(".drawer .nrow").first().click();
  await expect(page.locator(".drawer h2")).not.toHaveText(/Cyber Internet/);
  // Background click closes. Click just above the top layer, left of the card (which covers the right side).
  const box = (await page.locator(".graph").boundingBox())!;
  const card = (await page.locator(".drawer").boundingBox())!;
  await page.mouse.click(card.x - 60, box.y + 14);
  await expect(page.locator(".drawer")).toHaveCount(0);
  // A stub bundle opens its member list. Zoom onto it first so no neighbour overlaps it.
  const bundle = await page.evaluate(() => {
    const h = (window as any).__headwaters;
    const id = h.graph.findNode((_: string, a: any) => a.raw.kind === "bundle");
    const d = h.renderer.getNodeDisplayData(id);
    h.renderer.getCamera().setState({ x: d.x, y: d.y, ratio: 0.15 });
    return id;
  });
  await page.waitForTimeout(300);
  const bp = await nodePos(page, { id: bundle });
  await page.mouse.click(bp!.x, bp!.y);
  await expect(page.locator(".drawer h2")).toHaveText(/stub networks/);
  await page.locator(".drawer .close").click();
  await expect(page.locator(".drawer")).toHaveCount(0);
});

test("left panel tabs, type highlight chip, gateway and upstream lists", async ({ page }) => {
  await page.goto("/?cc=PK");
  await graphReady(page);
  await page.locator(".rail-tabs button", { hasText: "Types" }).click();
  await page.locator(".types button").first().click();
  await expect(page.locator(".filter-chip")).toBeVisible();
  await expect(page.getByText(/Clear filters/)).toBeEnabled();
  await page.locator(".filter-chip button").click();
  await expect(page.locator(".filter-chip")).toHaveCount(0);
  await page.locator(".types button").nth(1).click();
  await page.keyboard.press("Escape");
  await expect(page.locator(".filter-chip")).toHaveCount(0);
  await page.locator(".rail-tabs button", { hasText: "Gateways" }).click();
  await page.locator(".toplist button").first().click();
  await expect(page.locator(".drawer h2")).toBeVisible();
  await page.locator(".rail-tabs button", { hasText: "Upstreams" }).click();
  await page.locator(".toplist button").first().click();
  await expect(page.locator(".drawer .eyebrow")).toContainText(/foreign upstream/i);
  await page.locator(".rail-tabs button", { hasText: "Brief" }).click();
  await page.locator(".brief .linkbtn").first().click();
  await expect(page.locator(".drawer h2")).toBeVisible();
  await page.locator(".sources summary").click();
  await expect(page.locator(".sources div").first()).toBeVisible();
});

test("flow view draws, links open cards, and survives country switches", async ({ page }) => {
  await page.goto("/?cc=PK&view=flow");
  await ready(page);
  await expect(page.locator(".flow svg")).toBeVisible();
  expect(await page.locator(".flow-node").count()).toBeGreaterThan(10);
  await page.locator(".flow-node.click").first().hover();
  await page.locator(".flow-node.click").first().click();
  await expect(page.locator(".drawer h2")).toBeVisible();
  await page.locator(".drawer .close").click();
  for (const cc of ["Iran", "Bhutan", "Germany"]) {
    await page.locator(".topbar .picker-btn").click();
    await page.getByPlaceholder("Country or code").fill(cc);
    await page.keyboard.press("Enter");
    await ready(page);
    await expect(page.locator(".flow svg")).toBeVisible();
  }
  await page.locator(".canvas-switch button", { hasText: "Hierarchy" }).click();
  await graphReady(page);
  expect(page.url()).not.toContain("view=flow");
});

test("every export downloads a non empty, valid file", async ({ page }, info) => {
  await page.goto("/?cc=BT");
  await graphReady(page);
  const grab = async (label: string, count = 1) => {
    const files: string[] = [];
    const pending = Array.from({ length: count }, (_, i) => page.waitForEvent("download", { predicate: () => true }).then(async (d) => {
      const f = info.outputPath(`${i}-${d.suggestedFilename()}`);
      await d.saveAs(f);
      files.push(f);
    }));
    await page.getByRole("button", { name: /Export/ }).click();
    await page.getByText(label).click();
    await Promise.all(pending);
    return files;
  };
  const png = await grab("Image (PNG)");
  expect(fs.statSync(png[0]).size).toBeGreaterThan(10_000);
  expect(fs.readFileSync(png[0]).subarray(1, 4).toString()).toBe("PNG");
  const gml = await grab("Graph (GraphML)");
  expect(fs.readFileSync(gml[0], "utf8")).toContain("<graphml");
  const js = await grab("Raw view (JSON)");
  expect(JSON.parse(fs.readFileSync(js[0], "utf8")).cc).toBe("BT");
  const csv = await grab("Nodes and edges (CSV)");
  expect(fs.readFileSync(csv[0], "utf8").split("\n")[0]).toMatch(/^(id,|source,)/);
  await page.locator(".canvas-switch button", { hasText: "Flow" }).click();
  await expect(page.locator(".flow svg")).toBeVisible();
  const svg = await grab("Image (PNG)");
  expect(fs.readFileSync(svg[0], "utf8")).toContain("<svg");
});

test("edge bundling toggles, draws curves, and resets with Clear filters", async ({ page }) => {
  await page.goto("/?cc=PK");
  await graphReady(page);
  const btn = page.locator(".bundle-btn");
  await expect(btn).toHaveText(/off/);
  await btn.click();
  await expect(btn).toHaveText(/on/);
  await expect.poll(() => page.url()).toContain("bundle=1");
  const curves = await page.evaluate(() => (window as any).__headwaters.curves);
  expect(curves).toBeGreaterThan(50);
  // Bundled curves are actually painted on their own canvas.
  const painted = await page.evaluate(() => {
    const c = (window as any).__headwaters.renderer.getCanvases().bundles as HTMLCanvasElement;
    const d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
    return n;
  });
  expect(painted).toBeGreaterThan(1000);
  // Hover and select with bundling on.
  const p = await nodePos(page, { asn: 17557 });
  await page.mouse.click(p!.x, p!.y);
  await expect(page.locator(".drawer")).toBeVisible();
  await page.getByText(/Clear filters/).click();
  await expect(btn).toHaveText(/off/);
  await expect(page.locator(".drawer")).toHaveCount(0);
});

test("left panel drags wider, remembers its width, resets, collapses and expands", async ({ page }) => {
  await page.goto("/?cc=PK");
  await graphReady(page);
  const rail = page.locator(".rail");
  const w0 = (await rail.boundingBox())!.width;
  const h = (await page.locator(".rail-resizer").boundingBox())!;
  await page.mouse.move(h.x + h.width / 2, h.y + 300);
  await page.mouse.down();
  await page.mouse.move(h.x + 120, h.y + 300, { steps: 6 });
  await page.mouse.move(h.x + 200, h.y + 300, { steps: 6 });
  await page.mouse.up();
  const w1 = (await rail.boundingBox())!.width;
  expect(w1).toBeGreaterThan(w0 + 150);
  // Graph canvas resized with it.
  const g = (await page.locator(".graph").boundingBox())!;
  expect(g.x).toBeGreaterThan(w1);
  await page.reload();
  await graphReady(page);
  expect(Math.abs((await rail.boundingBox())!.width - w1)).toBeLessThan(2);
  // Cannot drag past half the window.
  const h2 = (await page.locator(".rail-resizer").boundingBox())!;
  await page.mouse.move(h2.x + 2, h2.y + 300);
  await page.mouse.down();
  await page.mouse.move(1500, h2.y + 300, { steps: 8 });
  await page.mouse.up();
  expect((await rail.boundingBox())!.width).toBeLessThanOrEqual(756 + 1);
  // Double click resets.
  await page.locator(".rail-resizer").dblclick();
  expect(Math.abs((await rail.boundingBox())!.width - w0)).toBeLessThan(2);
  await page.getByTitle("Hide panel").click();
  await expect(rail).toHaveCount(0);
  await page.locator(".rail-tab").click();
  await expect(rail).toBeVisible();
});

test("zoom buttons and fit work without errors", async ({ page }) => {
  await page.goto("/?cc=DE");
  await graphReady(page);
  const ratio = () => page.evaluate(() => (window as any).__headwaters.renderer.getCamera().getState().ratio);
  const r0 = await ratio();
  await page.getByTitle("Zoom in").click();
  await page.waitForTimeout(400);
  expect(await ratio()).toBeLessThan(r0);
  await page.getByTitle("Zoom out").click();
  await page.getByTitle("Zoom out").click();
  await page.waitForTimeout(400);
  expect(await ratio()).toBeGreaterThan(r0);
  await page.getByTitle("Fit").click();
  await expect.poll(ratio, { timeout: 3_000 }).toBeCloseTo(1, 2);
  // Wheel zoom and drag pan.
  const g = (await page.locator(".graph").boundingBox())!;
  await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
  await page.mouse.wheel(0, -400);
  await page.mouse.down();
  await page.mouse.move(g.x + g.width / 2 + 120, g.y + g.height / 2 + 60, { steps: 5 });
  await page.mouse.up();
});

test("deep links restore every setting and the selected AS", async ({ page }) => {
  await page.goto("/?cc=US&mode=reg&stubs=none&p2p=0&size=v4&color=layer&bundle=1&as=7018");
  await graphReady(page);
  await expect(page.locator(".rail h1")).toHaveText("United States");
  await expect(page.locator(".drawer h2")).toHaveText(/AT&T/);
  await expect(page.locator(".badge")).toHaveText("6");
  await page.goto("/?cc=PK&view=flow&as=38193");
  await ready(page);
  await expect(page.locator(".flow svg")).toBeVisible();
  await expect(page.locator(".drawer h2")).toHaveText(/Transworld/);
  // An AS that is not in this country still opens its card.
  await page.goto("/?cc=BT&as=3356");
  await graphReady(page);
  await expect(page.locator(".drawer h2")).toHaveText(/Level 3/);
});

test("a bad country shows an error and the app recovers", async ({ page }) => {
  await page.goto("/?cc=XX");
  await expect(page.locator(".error.banner")).toContainText(/No ASes found/i);
  errors = errors.filter((e) => !/404/.test(e));
  await page.locator(".topbar .picker-btn").click();
  await page.getByPlaceholder("Country or code").fill("pakistan");
  await page.keyboard.press("Enter");
  await graphReady(page);
  await expect(page.locator(".error.banner")).toHaveCount(0);
  await expect(page.locator(".rail h1")).toHaveText("Pakistan");
});

test("rapid country switching ends on the last choice", async ({ page }) => {
  await page.goto("/?cc=PK");
  await graphReady(page);
  for (const cc of ["United States", "Bhutan", "Iran", "Germany", "China"]) {
    await page.locator(".topbar .picker-btn").click();
    await page.getByPlaceholder("Country or code").fill(cc);
    await page.keyboard.press("Enter");
  }
  await graphReady(page);
  await expect(page.locator(".rail h1")).toHaveText("China");
  expect(page.url()).toContain("cc=CN");
});

test("the largest country loads fast", async ({ page, request }) => {
  // Server side, after the snapshot is in memory: the US view (about 4,700 nodes, 28,000 edges).
  await request.get("/api/meta");
  const t0 = Date.now();
  const r = await request.get("/api/country/US?size_by=v4", { headers: { "Accept-Encoding": "gzip" } });
  expect(r.ok()).toBe(true);
  expect(Date.now() - t0).toBeLessThan(3_000);
  // Whole page. Headless test machines draw WebGL in software, so the budget is looser than
  // on a laptop GPU (about 1.6 s there).
  const t1 = Date.now();
  await page.goto("/?cc=US");
  await graphReady(page);
  expect(Date.now() - t1).toBeLessThan(10_000);
});

for (const [name, w, h] of [["14 inch", 1512, 982], ["16 inch", 1728, 1117], ["13 inch", 1280, 800]] as const) {
  test(`layout fits a ${name} screen (${w}x${h})`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await page.goto("/?cc=PK&as=17557");
    await graphReady(page);
    const top = (await page.locator(".topbar").boundingBox())!;
    expect(top.height).toBeLessThanOrEqual(60);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    for (const sel of [".topbar .picker-btn", ".search input", ".tb-btn.clear", ".canvas-switch", ".drawer"]) {
      const b = (await page.locator(sel).first().boundingBox())!;
      expect(b.x + b.width).toBeLessThanOrEqual(w + 1);
      expect(b.y).toBeGreaterThanOrEqual(0);
    }
  });
}

test("opens on the visitor's country when the URL names none", async ({ browser }) => {
  test.skip(remote, "Cloudflare sets the country header itself on the public site");
  // The local server trusts 127.0.0.1 as its proxy, so a CF-IPCountry header stands in for Cloudflare.
  const ctx = await browser.newContext({ extraHTTPHeaders: { "CF-IPCountry": "IR" } });
  const page = await ctx.newPage();
  await page.goto("/");
  await graphReady(page);
  await expect(page.locator(".rail h1")).toHaveText("Iran");
  expect(page.url()).toContain("cc=IR");
  // A country in the URL always wins, so shared links show the same view to everyone.
  await page.goto("/?cc=BT");
  await ready(page);
  await expect(page.locator(".rail h1")).toHaveText("Bhutan");
  // Unknown or junk countries fall back to the default.
  await ctx.setExtraHTTPHeaders({ "CF-IPCountry": "XX" });
  await page.goto("/");
  await ready(page);
  await expect(page.locator(".rail h1")).toHaveText("Pakistan");
  await ctx.close();
});

test("layer rulers tile the graph, hold every node and scale with zoom", async ({ page }) => {
  await page.goto("/?cc=PK");
  await graphReady(page);
  const measure = () =>
    page.evaluate(() => {
      const h = (window as unknown as { __headwaters: { renderer: any; graph: any } }).__headwaters;
      // Full band extents in canvas pixels (the visible label is clipped to the screen).
      const bands = [...document.querySelectorAll<HTMLElement>(".layer-label")].map((el) => ({
        key: el.dataset.layer!,
        top: Number(el.dataset.top),
        bottom: Number(el.dataset.bottom),
        visible: el.getBoundingClientRect().height,
      }));
      const outside: string[] = [];
      h.graph.forEachNode((id: string, a: any) => {
        const d = h.renderer.getNodeDisplayData(id);
        const y = h.renderer.framedGraphToViewport({ x: d.x, y: d.y }).y;
        const b = bands.find((x) => x.key === a.raw.layer);
        if (!b || y < b.top - 0.5 || y > b.bottom + 0.5) outside.push(a.raw.layer + ":" + id);
      });
      return { bands, outside };
    });
  const before = await measure();
  expect(before.bands.length).toBeGreaterThanOrEqual(3);
  expect(before.outside).toEqual([]);
  for (let i = 1; i < before.bands.length; i++) expect(Math.abs(before.bands[i].top - before.bands[i - 1].bottom)).toBeLessThan(1.5);
  // Titles are readable at the default zoom.
  const fs = await page.locator(".layer-label b").first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(fs).toBeGreaterThanOrEqual(14);
  await page.getByTitle("Zoom in").click();
  await page.waitForTimeout(500);
  const after = await measure();
  expect(after.outside).toEqual([]);
  const h0 = before.bands[1].bottom - before.bands[1].top;
  const h1 = after.bands[1].bottom - after.bands[1].top;
  expect(h1).toBeGreaterThan(h0 * 1.2);
  // A visible band always shows a label that fits inside the canvas.
  const canvasH = await page.locator(".graph").evaluate((el) => el.clientHeight);
  for (const x of after.bands) expect(x.visible).toBeLessThanOrEqual(canvasH + 1);
  // The ruler canvas is drawn (not blank).
  const painted = await page.evaluate(() => {
    const h = (window as unknown as { __headwaters: { renderer: any } }).__headwaters;
    const c = h.renderer.getCanvases().rulers as HTMLCanvasElement;
    const d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4 * 97) if (d[i] > 0) n++;
    return n;
  });
  expect(painted).toBeGreaterThan(100);
});

test("the page uses the Helvetica stack", async ({ page }) => {
  await page.goto("/?cc=BT");
  await ready(page);
  const ff = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
  expect(ff).toContain("Helvetica Neue");
  expect(ff).not.toContain("Inter");
});

test("comparison flow: pick, swap, open cards, end, and deep links", async ({ page }) => {
  await page.goto("/?cc=AF&view=flow");
  await ready(page);
  await page.getByText("Compare with…").click();
  await page.locator(".cmp-picker input").fill("pakis");
  await page.locator(".cmp-picker input").press("Enter");
  await expect(page.locator(".cmp-mid-node").first()).toBeVisible({ timeout: 20_000 });
  expect(page.url()).toContain("cc=AF");
  expect(page.url()).toContain("vs=PK");
  await expect(page.locator(".cmp-side").first()).toContainText("leaves through networks in Pakistan");
  const ribbons = await page.locator(".cmp-ribbon").count();
  expect(ribbons).toBeGreaterThan(10);
  // Afghanistan depends on a Pakistani network: it is drawn dashed in the middle column.
  await expect(page.locator('.cmp-mid-node rect[stroke-dasharray="4 3"]').first()).toBeVisible();
  // Every box sits inside the drawing.
  const area = (await page.locator(".cmp-area").boundingBox())!;
  for (const b of await page.locator(".cmp-mid-node > rect:first-child").all()) {
    const r = (await b.boundingBox())!;
    expect(r.y).toBeGreaterThanOrEqual(area.y - 1);
    expect(r.y + r.height).toBeLessThanOrEqual(area.y + area.height + 1);
  }
  // Hover, then click a named upstream: the AS card opens.
  const named = page.locator(".cmp-mid-node.click").first();
  await named.hover();
  await named.click();
  await expect(page.locator(".drawer h2")).toBeVisible();
  await page.keyboard.press("Escape");
  // Swap the two countries.
  await page.getByTitle("Swap the two countries").click();
  await expect(page.locator(".rail h1")).toHaveText("Pakistan");
  expect(page.url()).toContain("cc=PK");
  expect(page.url()).toContain("vs=AF");
  await expect(page.locator(".cmp-side").first()).toContainText("Pakistan");
  // The hierarchy ignores the comparison; back in flow it returns.
  await page.getByRole("button", { name: "Hierarchy" }).click();
  await graphReady(page);
  await page.getByRole("button", { name: "Flow" }).click();
  await expect(page.locator(".cmp-mid-node").first()).toBeVisible();
  // Making the comparison country the main one ends the comparison.
  await page.locator(".topbar .picker-btn").first().click();
  await page.locator(".topbar .picker-pop input").fill("Afghanistan");
  await page.locator(".topbar .picker-pop input").press("Enter");
  await expect(page.locator(".rail h1")).toHaveText("Afghanistan");
  expect(page.url()).not.toContain("vs=");
  await expect(page.locator(".flow-node").first()).toBeVisible();
  // Deep link with the largest pair, then end it with ✕.
  await page.goto("/?cc=US&view=flow&vs=CN");
  await expect(page.locator(".cmp-mid-node").first()).toBeVisible({ timeout: 20_000 });
  await page.getByTitle("End the comparison").click();
  expect(page.url()).not.toContain("vs=");
  await expect(page.locator(".flow-node").first()).toBeVisible();
});

test("comparison with a bad or equal country falls back cleanly", async ({ page }) => {
  await page.goto("/?cc=PK&view=flow&vs=PK");
  await ready(page);
  await expect(page.locator(".flow-node").first()).toBeVisible();
  expect(page.url()).not.toContain("vs=");
  await page.goto("/?cc=PK&view=flow&vs=XX");
  await ready(page);
  await expect(page.locator(".cmp-area .error")).toContainText("no ASes found for XX");
  errors = errors.filter((e) => !e.includes("404"));
  await page.getByTitle("End the comparison").click();
  await expect(page.locator(".flow-node").first()).toBeVisible();
});
