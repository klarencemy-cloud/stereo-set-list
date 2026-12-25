// Opens the screens of the given lists in Chrome and reports what is wrong with them.
//   node prototype/redesign/check.mjs song            every state, at 390 light, 360 dark, 1280 light and dark
//   node prototype/redesign/check.mjs song --shots C:/some/folder      and saves a picture of each
import puppeteer from "puppeteer-core";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
const here = import.meta.dirname, dir = path.join(here, "screens");
const args = process.argv.slice(2), si = args.indexOf("--shots"), shots = si < 0 ? null : args.splice(si, 2)[1];
const SCREENS = [];
for (const l of args.length ? args : fs.readdirSync(path.join(dir, "lists")).map((f) => f.slice(0, -3))) new Function("SCREENS", fs.readFileSync(path.join(dir, "lists", l + ".js"), "utf8"))(SCREENS);
const all = [...new Set(SCREENS.flatMap((g) => g.screens.flatMap(([, h, s]) => [h, ...Object.keys(s ?? {}).map((k) => h.split("#")[0] + "#state=" + k)])))];
if (shots) fs.mkdirSync(shots, { recursive: true });
const avoid = [];
for (const e of fs.readFileSync(path.join(here, "../../GLOSSARY.md"), "utf8").split(/\r?\n(?=\*\*)/)) { const t = e.match(/\*\*(.+?)\*\*/)?.[1], a = e.match(/^_Avoid_: (.*)$/m)?.[1]; if (a) for (const w of a.replace(/\(.*?\)/g, "").split(/[,.]/)) if (w.trim()) avoid.push([w.trim(), t]); }
const SIZES = [[390, 844, "light"], [360, 740, "dark"], [1280, 800, "light"], [1280, 800, "dark"]];
const said = new Set(), words = new Map();
let bad = 0;
const say = (where, what) => { bad++; const k = where.split(" @")[0] + what; if (!said.has(k)) { said.add(k); console.log(where + "\n    " + what); } };
async function one(page, href, [w, h, theme]) {
  const where = `${href} @${w} ${theme}`;
  page.removeAllListeners("pageerror");
  page.on("pageerror", (e) => say(where, "SCRIPT ERROR " + String(e).slice(0, 200)));
  await page.goto("about:blank");
  const [f, s = ""] = href.split("#");
  await page.goto(pathToFileURL(path.join(dir, f)) + "#" + (s ? s + "&" : "") + "theme=" + theme, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  await new Promise((r) => setTimeout(r, 260));
  const got = await page.evaluate(() => {
    const out = [], cv = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    const px = (c) => { cv.clearRect(0, 0, 1, 1); cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); const d = cv.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
    const lum = (c) => { const f = c.slice(0, 3).map((v) => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]; };
    const over = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
    const name = (e) => `<${e.tagName.toLowerCase()}${e.className && typeof e.className == "string" ? "." + e.className.split(" ").join(".") : ""}> "${(e.ariaLabel || e.textContent || e.placeholder || "").trim().slice(0, 40)}"`;
    const seen = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility != "hidden" && !e.closest(".sr,[inert]"); };
    const wide = document.documentElement.scrollWidth - innerWidth;
    if (wide > 0) { const who = [...document.querySelectorAll("body *")].filter((e) => seen(e) && e.getBoundingClientRect().right > innerWidth + 1).slice(0, 3).map(name); out.push(`WIDER THAN THE SCREEN by ${wide}px: ${who.join(", ")}`); }
    if (!document.querySelector("h1")) out.push("NO H1");
    const sc = document.querySelector(".scene"), bx = document.querySelector(".boxp");
    if (sc && bx && innerWidth >= 900 && Math.abs(sc.getBoundingClientRect().top - bx.parentElement.getBoundingClientRect().top) > 2) out.push("THE STAGE PICTURE IS NOT BESIDE THE FORM");
    for (const e of document.querySelectorAll("button,a[href],input,select,textarea,[role=button]")) {
      if (!seen(e)) continue;
      const r = e.getBoundingClientRect(), inline = getComputedStyle(e).display == "inline";
      if (!inline && !e.closest("label,.check") && (r.height < 43.5 || r.width < 43.5)) out.push(`SMALL TO PRESS ${Math.round(r.width)}x${Math.round(r.height)} ${name(e)}`);
      if (!(e.ariaLabel || e.getAttribute("aria-labelledby") || e.textContent.trim() || e.title || e.labels?.length || e.type == "hidden")) out.push(`NO NAME ${e.outerHTML.slice(0, 90)}`);
    }
    for (const e of document.querySelectorAll("button,.btn,.chip,.tag,.key,.seg>*,h1,h2,h3")) if (seen(e) && getComputedStyle(e).textOverflow != "ellipsis" && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display != "inline") out.push(`WORDS CUT OFF ${name(e)}`);
    const walk = document.createTreeWalker(document.body, 4), text = [];
    while (walk.nextNode()) {
      const e = walk.currentNode.parentElement, x = walk.currentNode.data.trim();
      if (!x || e.closest("script,style") || !seen(e)) continue;
      text.push(x);
      const cs = getComputedStyle(e), fs = parseFloat(cs.fontSize);
      if (fs < 11.5) out.push(`TINY TEXT ${fs}px "${x.slice(0, 30)}"`);
      if (e.closest("[disabled]")) continue;
      let bg = [255, 255, 255, 1], pic = false; const st = [];
      for (let q = e; q; q = q.parentElement) { const s = getComputedStyle(q); if (s.backgroundImage != "none") pic = true; const c = px(s.backgroundColor); st.push(c); if (c[3] == 1 || pic) break; }
      if (pic) continue;
      for (const c of st.reverse()) bg = over(c, bg);
      const a = lum(over(px(cs.color), bg)), b = lum(bg), k = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      if (k < (fs >= 24 || (fs >= 18.6 && +cs.fontWeight >= 700) ? 3 : 4.5)) out.push(`LOW CONTRAST ${k.toFixed(2)} "${x.slice(0, 30)}" in ${name(e)}`);
    }
    return { out, text, links: [...document.querySelectorAll("a[href]")].map((a) => a.getAttribute("href")) };
  });
  for (const o of got.out) say(where, o);
  for (const l of got.links) { const f = l.split("#")[0]; if (f && !/^https?:|^mailto:/.test(f) && !fs.existsSync(path.join(dir, f))) say(href.split("#")[0], "LINK TO A FILE THAT ISN'T THERE (yet) " + f); }
  for (const x of got.text) for (const [a, t] of avoid) if (new RegExp(`\\b${a.replace(/[^\w ]/g, ".")}s?\\b`, "i").test(x)) words.set(`"${x.slice(0, 60)}" uses "${a}" (glossary: ${t})`, href);
  if (shots) await page.screenshot({ path: path.join(shots, `${href.replace(/\.html(#state=)?/, "-").replace(/-$/, "")}-${w}-${theme}.png`) });
}
// One Chrome for the phone sizes and one for desktop, one tab each: tabs of one Chrome wait on each other for pictures.
await Promise.all([SIZES.slice(0, 2), SIZES.slice(2)].map(async (sizes) => {
  const browser = await puppeteer.launch({ channel: "chrome" }), page = await browser.newPage();
  for (const size of sizes) {
    await page.setViewport({ width: size[0], height: size[1] });
    for (const h of all) try { await one(page, h, size); } catch (e) { say(h + " @" + size, "COULD NOT OPEN " + String(e).slice(0, 160)); }
  }
  await browser.close();
}));
if (words.size) console.log("\nWORDS TO LOOK AT (some are fine where the word means something else)"); for (const [w, h] of words) console.log(`    ${h}: ${w}`);
console.log(`\n${Math.round(performance.now() / 1000)}s, ${all.length} screens and states, ${bad ? said.size + " kinds of problem" : "no problems"}`);
