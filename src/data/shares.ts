// /share 페이지에 보이는 공유 자료 목록. 새 자료는 여기에 추가하면 된다(위가 최신)
// href 가 있으면 바깥 링크, files 가 있으면 비밀번호를 넣고 받는 잠긴 자료다
export type LinkShare = { title: string; note: string; href: string };
export type LockedShare = {
  title: string;
  /** 제목 아래에 보이는 공개 대상 */
  note: string;
  id: string;
  /** 받을 수 있는 기간. from 이상 until 미만 */
  from: string;
  until: string;
  periodLabel: string;
  /** 받을 수 있는 기기(브라우저) 수. 1000 미만 */
  maxDevices: number;
  /** pathname 은 비공개 Vercel Blob 안의 경로, filename 은 내려받을 때의 이름 */
  files: { key: string; label: string; pathname: string; filename: string }[];
};
export type Share = LinkShare | LockedShare;

export const shares: Share[] = [
  {
    title: "Claude Code로 구현하는 조사·보고 업무 자동화",
    note: "한국소비자원 임직원용",
    id: "claude-code-report",
    from: "2026-12-16T00:00:00+09:00",
    until: "2026-12-17T00:00:00+09:00",
    periodLabel: "2026년 12월 16일 하루",
    maxDevices: 100,
    files: [
      {
        key: "slides",
        label: "교안 PDF",
        pathname: "claude-code-report/slides.pdf",
        filename: "Claude Code로 구현하는 조사·보고 업무 자동화_교안.pdf",
      },
      {
        key: "practice",
        label: "실습자료 ZIP",
        pathname: "claude-code-report/practice.zip",
        filename: "Claude Code로 구현하는 조사·보고 업무 자동화_실습자료.zip",
      },
    ],
  },
  {
    title: "퇴근후딴짓의 Google AI Studio 101 가이드",
    note: "무료 공개",
    href: "https://drive.google.com/file/d/1Sj8Oblu6R2OSlFZPN2xcv1IOgSs0tBr-/view?usp=drive_link",
  },
];
