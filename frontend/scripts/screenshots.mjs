// Takes the README screenshots from the public site. Run: node scripts/screenshots.mjs (from frontend/)
import { chromium } from "@playwright/test";

const base = process.env.BASE_URL ?? "https://internet-headwaters.sumeer.net";
const out = new URL("../../docs/img/", import.meta.url).pathname;
const shots = [
  ["hierarchy-pk.png", "/?cc=PK", null],
  ["flow-pk.png", "/?cc=PK&view=flow", null],
  ["card-ir.png", "/?cc=IR&color=layer&as=12880", ".drawer h2"],
  ["compare-af-pk.png", "/?cc=AF&view=flow&vs=PK", ".cmp-mid-node"],
];

const browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 1512, height: 900 }, deviceScaleFactor: 1 });
for (const [name, path, wait] of shots) {
  await page.goto(base + path);
  await page.locator(".rail h1").waitFor();
  if (wait) await page.locator(wait).first().waitFor();
  await page.waitForTimeout(2500);
  await page.screenshot({ path: out + name });
  console.log("saved", out + name);
}
await browser.close();
