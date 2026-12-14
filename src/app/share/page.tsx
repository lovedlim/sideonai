import type { Metadata } from "next";
import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";
import { shares } from "@/data/shares";

// 공유 자료 목록. 각 자료는 구글 드라이브 등 바깥 링크로 새 탭에서 열린다(바로 내려받지 않는다)
export const metadata: Metadata = {
  title: "공유 자료",
  description: "SideOnAI 공유 자료",
  alternates: { canonical: "/share" },
  robots: { index: false, follow: false },
};

export default function SharePage() {
  return (
    <div className="flex min-h-screen flex-col bg-bg">
      <SiteHeader />
      <main id="main" className="flex-1 px-5 pt-36 pb-24 sm:px-8">
        <div className="mx-auto w-full max-w-6xl">
          <h1 className="text-[clamp(1.9rem,4vw,3.25rem)] font-bold leading-[1.12] tracking-[-0.03em]">공유 자료</h1>
          <ul className="mt-10 border-t border-line">
            {shares.map((s) => (
              <li key={s.href} className="border-b border-line">
                <a
                  href={s.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between gap-4 py-5 text-lg transition hover:text-accent"
                >
                  {s.title}
                  <span aria-hidden className="text-muted">↗</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
