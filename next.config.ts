import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 사진은 기기 폭에 맞춰 줄이고 AVIF·WebP로 바꿔 보낸다. 한 번 만든 결과는 30일 동안 캐시한다
  images: {
    formats: ["image/avif", "image/webp"],
    qualities: [45, 60, 75],
    minimumCacheTTL: 60 * 60 * 24 * 30,
  },
  // 한국소비자원 2차 실습 사이트(Cloudflare Workers). 주소는 www.sideonai.com/kca 그대로 보이고 내용은 Worker 가 준다
  async rewrites() {
    return {
      beforeFiles: [
        { source: "/kca", destination: "https://practice-site.sfa-walkie-talkie.workers.dev/kca" },
        { source: "/kca/:path*", destination: "https://practice-site.sfa-walkie-talkie.workers.dev/kca/:path*" },
      ],
      afterFiles: [],
      fallback: [],
    };
  },
  async redirects() {
    return [
      { source: "/home", destination: "/", permanent: true },
      {
        source: "/typing",
        destination: "https://claude-typing-test.vercel.app/",
        permanent: false,
      },
      {
        source: "/md",
        destination: "https://md-editor-pink-phi.vercel.app/",
        permanent: false,
      },
      {
        source: "/code",
        destination: "https://code.sideonai.com/",
        permanent: false,
      },
      // 공유용 구글 드라이브 파일
      {
        source: "/share",
        destination: "https://drive.google.com/file/d/1Sj8Oblu6R2OSlFZPN2xcv1IOgSs0tBr-/view?usp=drive_link",
        permanent: false,
      },
    ];
  },
};

export default nextConfig;
