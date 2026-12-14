import type { Metadata } from "next";
import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";

// 공유 자료. 파일은 구글 드라이브에 두고, 버튼을 누르면 드라이브 보기 화면으로 간다(바로 내려받지 않는다)
const DRIVE_URL = "https://drive.google.com/file/d/1Sj8Oblu6R2OSlFZPN2xcv1IOgSs0tBr-/view?usp=drive_link";

export const metadata: Metadata = {
  title: "퇴근후딴짓의 Google AI Studio 101 가이드",
  description: "퇴근후딴짓의 Google AI Studio 101 가이드",
  alternates: { canonical: "/share" },
  robots: { index: false, follow: false },
};

export default function SharePage() {
  return (
    <div className="flex min-h-screen flex-col bg-bg">
      <SiteHeader />
      <main id="main" className="flex flex-1 items-center px-5 pt-28 pb-16 sm:px-8">
        <div className="mx-auto w-full max-w-6xl">
          <h1 className="text-[clamp(1.9rem,4vw,3.25rem)] font-bold leading-[1.12] tracking-[-0.03em]">
            퇴근후딴짓의 Google AI Studio 101 가이드
          </h1>
          <a
            href={DRIVE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-8 inline-flex rounded-full bg-accent px-6 py-3 text-[0.95rem] font-semibold text-bg transition hover:shadow-[0_0_32px_rgba(77,243,255,0.55)]"
          >
            구글 드라이브에서 보기
          </a>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
