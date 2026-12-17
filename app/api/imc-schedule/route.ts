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
    return NextResponse.json({ ok: true, title: meta.data.properties?.title, tabs, tab, values: vals.data.values, mFormula: forms.data.values });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: String(e?.message || e) });
  }
}
