import type { Config } from "tailwindcss";
// eslint-disable-next-line @typescript-eslint/no-var-requires
const base = require("tailwindcss/colors");

// MARK 2026-12-21 소천님·팀장님: 디자인 톤다운(구버전 = git 브랜치 ui-v1-before-redesign)
// ① 색: 튀는 색(파랑·빨강·초록·노랑·보라 …)의 채도를 낮춰 보기 편하게 — 회색 계열(slate·gray 등)은 그대로
// ② 모서리: 덜 둥글게  ③ 그림자: 거의 없이(얇은 테두리로 구분)  ④ 글꼴: Pretendard(app/layout.tsx·globals.css)
const TONED = ["blue", "indigo", "violet", "purple", "fuchsia", "pink", "rose", "red", "orange", "amber", "yellow", "lime", "green", "emerald", "teal", "cyan", "sky"];

function hexToHsl(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
function hslToHex(h: number, s: number, l: number) {
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(c * 255).toString(16).padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}
// 진한 칸(500~900)은 채도를 더 낮추고, 연한 바탕 칸(50~200)은 조금만 — 바탕은 은은하게 남기고 글씨·막대는 차분하게
const SAT: Record<string, number> = { "50": 0.8, "100": 0.75, "200": 0.7, "300": 0.65, "400": 0.6, "500": 0.55, "600": 0.55, "700": 0.55, "800": 0.55, "900": 0.55, "950": 0.55 };
const toned: Record<string, Record<string, string>> = {};
for (const name of TONED) {
  const pal = base[name] as Record<string, string>;
  toned[name] = {};
  for (const [shade, hex] of Object.entries(pal)) {
    const [h, s, l] = hexToHsl(hex);
    // 진한 칸은 아주 살짝 어둡게(채도가 빠지면 밝아 보이는 걸 보정)
    const dl = Number(shade) >= 500 ? -0.02 : 0;
    toned[name][shade] = hslToHex(h, s * (SAT[shade] ?? 0.6), Math.max(0, Math.min(1, l + dl)));
  }
}

const config: Config = {
  content: ["./app/**/*.{js,ts,jsx,tsx}", "./components/**/*.{js,ts,jsx,tsx}", "./lib/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: toned,
      borderRadius: {
        sm: "2px",
        DEFAULT: "3px",
        md: "4px",
        lg: "4px",
        xl: "5px",
        "2xl": "6px",
        "3xl": "8px",
      },
      boxShadow: {
        sm: "0 1px 0 rgba(15, 23, 42, 0.03)",
        DEFAULT: "0 1px 2px rgba(15, 23, 42, 0.05)",
        md: "0 2px 6px rgba(15, 23, 42, 0.06)",
        lg: "0 4px 12px rgba(15, 23, 42, 0.08)",
        xl: "0 8px 20px rgba(15, 23, 42, 0.10)",
        "2xl": "0 12px 28px rgba(15, 23, 42, 0.12)",
      },
      fontFamily: {
        sans: ['"Pretendard Variable"', "Pretendard", '"Noto Emoji"', '"Noto Sans KR"', "system-ui", "-apple-system", "sans-serif"],
      },
    },
  },
  plugins: [],
};
export default config;
