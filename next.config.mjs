const nextConfig = {
  experimental: {
    // 2026-12-21: 리뷰 PNG(텔레그램) — 헤드리스 크롬은 번들하지 않고 그대로, 바이너리는 png 함수에만 포함
    serverComponentsExternalPackages: ["@sparticuz/chromium", "puppeteer-core"],
    outputFileTracingIncludes: { "/api/review/png": ["./node_modules/@sparticuz/chromium/bin/**"], "/api/online-stockout/pdf": ["./node_modules/@sparticuz/chromium/bin/**"] },
  },
};
export default nextConfig;
