import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { SiteFooter } from "@/components/site-footer";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const description = "서로 다른 사람들의 조건을 합쳐, 오늘 서울에서 갈 곳을 추천해 드려요.";

export const metadata: Metadata = {
  metadataBase: new URL("https://moojigae.vercel.app"),
  title: "무지개",
  description,
  // 메신저에 링크를 보냈을 때 보이는 미리보기. 개인 정보는 넣지 않는다.
  openGraph: { title: "무지개", description, siteName: "무지개", locale: "ko_KR", type: "website" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="ko"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        {children}
        <SiteFooter />
      </body>
    </html>
  );
}
