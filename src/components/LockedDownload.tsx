"use client";

import { useId, useRef, useState, type FormEvent } from "react";

type Props = {
  id: string;
  title: string;
  periodLabel: string;
  files: { key: string; label: string }[];
};

async function request(body: Record<string, string>): Promise<{ url?: string; error?: string }> {
  try {
    const res = await fetch("/api/share/download", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    return res.ok ? data : { error: data.message };
  } catch {
    return { error: "연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요." };
  }
}

// 목록에는 한 줄만 보이고, 누르면 창이 열린다. 비밀번호를 한 번 확인하면 파일별 받기 버튼이 나온다
// 비밀번호와 기간은 서버(/api/share/download)가 검사한다
export default function LockedDownload({ id, title, periodLabel, files }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const uid = useId();
  const [password, setPassword] = useState("");
  const [unlocked, setUnlocked] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [started, setStarted] = useState<string[]>([]);

  async function unlock(e: FormEvent) {
    e.preventDefault();
    setBusy("unlock");
    setError("");
    const result = await request({ id, password });
    setBusy(null);
    if (result.error) setError(result.error);
    else setUnlocked(true);
  }

  async function download(file: string) {
    setBusy(file);
    setError("");
    const result = await request({ id, file, password });
    setBusy(null);
    if (!result.url) {
      setError(result.error ?? "다운로드를 시작하지 못했습니다.");
      return;
    }
    setStarted((s) => [...s, file]);
    window.location.assign(result.url);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => dialog.current?.showModal()}
        aria-haspopup="dialog"
        className="flex w-full cursor-pointer items-center justify-between gap-4 py-5 text-left text-lg transition hover:text-accent-ink"
      >
        <span>
          {title}
          <span className="mt-1 block text-sm text-muted">{periodLabel} 공개</span>
        </span>
        <svg
          role="img"
          aria-label="비밀번호 필요"
          viewBox="0 0 24 24"
          className="size-5 shrink-0 text-muted"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
        >
          <rect x="5" y="11" width="14" height="9" rx="2" />
          <path d="M8 11V8a4 4 0 0 1 8 0v3" />
        </svg>
      </button>

      <dialog
        ref={dialog}
        aria-labelledby={`${uid}-title`}
        onClick={(e) => e.target === e.currentTarget && dialog.current?.close()}
        onClose={() => setError("")}
        className="m-auto w-[calc(100%-2.5rem)] max-w-md rounded-2xl bg-bg text-ink backdrop:bg-ink/60"
      >
        <div className="p-6 sm:p-8">
          <div className="flex items-start justify-between gap-4">
            <h2 id={`${uid}-title`} className="text-balance text-xl font-bold leading-snug">
              {title}
            </h2>
            <button
              type="button"
              onClick={() => dialog.current?.close()}
              aria-label="닫기"
              className="-mr-3 -mt-2 grid size-11 shrink-0 cursor-pointer place-items-center text-muted transition hover:text-ink"
            >
              ✕
            </button>
          </div>

          {unlocked ? (
            <ul className="mt-5 border-t border-line">
              {files.map((f) => (
                <li key={f.key} className="flex items-center justify-between gap-4 border-b border-line py-3">
                  {f.label}
                  <button
                    type="button"
                    onClick={() => download(f.key)}
                    disabled={busy !== null}
                    aria-label={`${f.label} 받기`}
                    className="min-h-11 shrink-0 cursor-pointer rounded-full bg-ink px-5 font-bold text-bg transition hover:bg-accent-ink disabled:opacity-50"
                  >
                    {busy === f.key ? "준비 중" : started.includes(f.key) ? "다시 받기" : "받기"}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <form onSubmit={unlock} className="mt-5">
              <label htmlFor={`${uid}-pw`} className="text-sm text-muted">
                비밀번호
              </label>
              <input
                id={`${uid}-pw`}
                type="text"
                required
                autoFocus
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="off"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                aria-invalid={error !== ""}
                aria-describedby={`${uid}-error`}
                className="mt-2 w-full rounded-lg border border-line bg-bg px-4 py-3 text-base text-ink focus:border-accent-ink focus:outline-none"
              />
              <button
                type="submit"
                disabled={busy !== null}
                className="mt-3 min-h-12 w-full cursor-pointer rounded-full bg-ink font-bold text-bg transition hover:bg-accent-ink disabled:opacity-50"
              >
                {busy ? "확인 중" : "확인"}
              </button>
            </form>
          )}
          <p id={`${uid}-error`} role="alert" className="mt-3 text-sm text-red-700 empty:hidden">
            {error}
          </p>
        </div>
      </dialog>
    </>
  );
}
