import type { MetadataRoute } from "next";

// 로그인한 사람의 화면은 검색에 수집하지 않는다. 공유 링크(/r, /join)는 미리보기를 위해 막지 않고
// 각 페이지의 noindex 로 검색 노출만 막는다.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/groups", "/profile", "/onboarding", "/auth"] },
  };
}
