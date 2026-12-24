import type { MetadataRoute } from "next";

// 로그인한 사람의 화면은 검색에 수집하지 않는다. 공유 링크(/r, /join)는 미리보기를 위해 막지 않고
// noindex 로 검색 노출만 막는다. 로그인 전의 /join 은 /login 으로 넘어가므로 /login 에도 noindex 를 둔다.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/groups", "/profile", "/onboarding", "/auth"] },
  };
}
