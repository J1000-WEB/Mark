import { NextResponse } from "next/server";
import { getSheetsClient } from "@/lib/googleSheets";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const SHEET = "1Z6Oo4G1u9new27PaByw6270BzIAYS5vM_7KlCurhOP4";
const GID = 625465896;

/** 2026-12-17 점검용: IMC 입력 시트 구조 보기 (?debug=1) */
export async function GET(req: Request) {
  const u = new URL(req.url);
  try {
    const sheets = await getSheetsClient();
    const meta = await sheets.spreadsheets.get({ spreadsheetId: SHEET, fields: "properties.title,sheets.properties" });
    const tabs = (meta.data.sheets || []).map((s) => ({ title: s.properties?.title, id: s.properties?.sheetId, rows: s.properties?.gridProperties?.rowCount }));
    const tab = tabs.find((t) => t.id === GID)?.title || "";
    const n = Number(u.searchParams.get("n") || 25);
    const [vals, forms] = await Promise.all([
      sheets.spreadsheets.values.get({ spreadsheetId: SHEET, range: `'${tab}'!A1:Z${n}`, valueRenderOption: "FORMATTED_VALUE" }),
      sheets.spreadsheets.values.get({ spreadsheetId: SHEET, range: `'${tab}'!M1:M${n}`, valueRenderOption: "FORMULA" }),
    ]);
    const raw = await sheets.spreadsheets.values.get({ spreadsheetId: SHEET, range: `'${tab}'!A1:C${n}`, valueRenderOption: "UNFORMATTED_VALUE" });
    const grid = await sheets.spreadsheets.get({ spreadsheetId: SHEET, ranges: [`'${tab}'!M5:N8`], includeGridData: true }).then((r) => JSON.stringify(r.data.sheets?.[0]?.data?.[0]?.rowData || []).slice(0, 3000)).catch((e) => String(e));
    let xlsx: any = null;
    if (u.searchParams.get("xlsx")) {
      const { google } = await import("googleapis");
      const { getPrivateKey } = await import("@/lib/googleSheets");
      const auth = new google.auth.JWT({ email: process.env.GOOGLE_CLIENT_EMAIL, key: getPrivateKey(), scopes: ["https://www.googleapis.com/auth/drive.readonly"] });
      const t = await auth.authorize();
      const r = await fetch(`https://docs.google.com/spreadsheets/d/${SHEET}/export?format=xlsx&gid=${GID}`, { headers: { Authorization: `Bearer ${t.access_token}` } });
      const buf = Buffer.from(await r.arrayBuffer());
      const JSZip = (await import("jszip")).default;
      const zip = await JSZip.loadAsync(buf);
      xlsx = { status: r.status, bytes: buf.length, files: Object.keys(zip.files).filter((f) => !/sheet\d+\.xml$|styles|theme/.test(f)).slice(0, 80) };
      const d = await zip.file("xl/drawings/drawing1.xml")!.async("string");
      const rels = await zip.file("xl/drawings/_rels/drawing1.xml.rels")!.async("string");
      const relMap: Record<string, string> = {};
      for (const m of rels.matchAll(/Id="([^"]+)"[^>]*Target="([^"]+)"/g)) relMap[m[1]] = m[2];
      xlsx.anchors = [...d.matchAll(/<xdr:from><xdr:col>(\d+)<\/xdr:col><xdr:colOff>(-?\d+)<\/xdr:colOff><xdr:row>(\d+)<\/xdr:row><xdr:rowOff>(-?\d+)<\/xdr:rowOff><\/xdr:from><xdr:ext cx="(\d+)" cy="(\d+)"[\s\S]*?r:embed="([^"]+)"/g)].map((m) => [+m[1], Math.round(+m[2] / 9525), +m[3] + 1, Math.round(+m[5] / 9525), Math.round(+m[6] / 9525), relMap[m[7]]]);
      const sh = await zip.file("xl/worksheets/sheet1.xml")!.async("string");
      xlsx.cols = (sh.match(/<cols>[\s\S]*?<\/cols>/) || [""])[0].slice(0, 1500);
    }
    return NextResponse.json({ ok: true, raw: raw.data.values, grid, xlsx, title: meta.data.properties?.title, tabs, tab, values: vals.data.values, mFormula: forms.data.values });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: String(e?.message || e) });
  }
}
