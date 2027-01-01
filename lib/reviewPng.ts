// MARK 2026-12-21 소천님: 리뷰 "자세히 보기" 화면을 이미지로 찍어 텔레그램에 보냄 — Vercel 함수 안 헤드리스 크롬(@sparticuz/chromium).
// 찍는 화면 = /review/shot(표만). 로그인(AuthGate)은 localStorage mark_auth로 통과.
const SITE = (process.env.NEXT_PUBLIC_SITE_URL || process.env.MARK_BASE_URL || "https://mark-khaki.vercel.app").replace(/\/$/, "");

export async function renderReviewPng(kind: string, key: string): Promise<Buffer> {
  const chromium = (await import("@sparticuz/chromium")).default as any;
  const puppeteer = (await import("puppeteer-core")).default as any;
  const browser = await puppeteer.launch({
    args: chromium.args,
    executablePath: await chromium.executablePath(),
    headless: true,
    defaultViewport: { width: kind === "monthly" || kind === "yearly" ? 784 : 544, height: 900, deviceScaleFactor: 2 },
  });
  try {
    const page = await browser.newPage();
    await page.evaluateOnNewDocument(() => { try { localStorage.setItem("mark_auth", "true"); } catch {} });
    await page.goto(`${SITE}/review/shot?kind=${encodeURIComponent(kind)}&key=${encodeURIComponent(key)}`, { waitUntil: "networkidle2", timeout: 60000 });
    await page.waitForSelector("body[data-shot-ready]", { timeout: 60000 });
    // 상품 사진·글꼴 로딩 기다림
    await page.evaluate(async () => {
      await (document as any).fonts?.ready;
      const imgs = Array.from(document.images);
      await Promise.race([Promise.all(imgs.map((i) => (i.complete ? 0 : new Promise((r) => { i.onload = i.onerror = r; })))), new Promise((r) => setTimeout(r, 15000))]);
    });
    if ((await page.$eval("body", (b: any) => b.getAttribute("data-shot-ready"))) === "error") throw new Error("리뷰 화면 오류(저장본 없음?)");
    const el = await page.$("#shot");
    const png = await el.screenshot({ type: "png" });
    return Buffer.from(png);
  } finally {
    await browser.close().catch(() => {});
  }
}


/** 대시보드 화면 하나를 PNG 또는 PDF로(화면이 body[data-shot-ready]를 세우면 찍음). PDF는 A4 가로 한 장. */
export async function renderPage(path: string, opts: { pdf?: boolean; width?: number; selector?: string } = {}): Promise<Buffer> {
  const chromium = (await import("@sparticuz/chromium")).default as any;
  const puppeteer = (await import("puppeteer-core")).default as any;
  const browser = await puppeteer.launch({ args: chromium.args, executablePath: await chromium.executablePath(), headless: true, defaultViewport: { width: opts.width || 1123, height: 794, deviceScaleFactor: 2 } });
  try {
    const page = await browser.newPage();
    await page.evaluateOnNewDocument(() => { try { localStorage.setItem("mark_auth", "true"); } catch {} });
    await page.goto(`${SITE}${path}`, { waitUntil: "networkidle2", timeout: 90000 });
    await page.waitForSelector("body[data-shot-ready]", { timeout: 90000 });
    await page.evaluate(async () => {
      await (document as any).fonts?.ready;
      const imgs = Array.from(document.images);
      await Promise.race([Promise.all(imgs.map((i) => (i.complete ? 0 : new Promise((r) => { i.onload = i.onerror = r; })))), new Promise((r) => setTimeout(r, 20000))]);
    });
    if ((await page.$eval("body", (b: any) => b.getAttribute("data-shot-ready"))) === "error") throw new Error("화면 오류(저장본 없음?)");
    if (opts.pdf) {
      const pdf = await page.pdf({ format: "A4", landscape: true, printBackground: true, margin: { top: "6mm", bottom: "6mm", left: "6mm", right: "6mm" }, pageRanges: "1" });
      return Buffer.from(pdf);
    }
    const el = await page.$(opts.selector || "#shot");
    return Buffer.from(await el.screenshot({ type: "png" }));
  } finally {
    await browser.close().catch(() => {});
  }
}
