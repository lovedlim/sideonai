// /share 페이지에 보이는 공유 자료 목록. 새 자료는 여기에 한 줄 추가하면 된다(위가 최신)
export type Share = { title: string; href: string };

export const shares: Share[] = [
  {
    title: "퇴근후딴짓의 Google AI Studio 101 가이드",
    href: "https://drive.google.com/file/d/1Sj8Oblu6R2OSlFZPN2xcv1IOgSs0tBr-/view?usp=drive_link",
  },
];
