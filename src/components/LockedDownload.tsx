"use client";

import { useState, type FormEvent } from "react";

type Props = {
  id: string;
  title: string;
  periodLabel: string;
  files: { key: string; label: string }[];
};

// 비밀번호를 넣고 파일별 버튼으로 받는다. 비밀번호와 기간은 서버(/api/share/download)가 검사한다
export default function LockedDownload({ id, title, periodLabel, files }: Props) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const button = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const file = button?.value || files[0].key;
    setBusy(file);
    setNotice(null);
    try {
      const res = await fetch("/api/share/download", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, file, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setNotice({ text: data.message, error: true });
        return;
      }
      setNotice({ text: "다운로드를 시작했습니다.", error: false });
      window.location.assign(data.url);
    } catch {
      setNotice({ text: "연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.", error: true });
    } finally {
      setBusy(null);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="py-5">
      <h2 className="text-lg">{title}</h2>
      <p className="mt-1 text-sm text-muted">{periodLabel}만 비밀번호를 입력하고 받을 수 있습니다.</p>
      <div className="mt-4 flex flex-col gap-3 sm:flex-row">
        <input
          type="password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          aria-label={`${title} 비밀번호`}
          placeholder="비밀번호"
          autoComplete="off"
          className="w-full rounded-sm border border-line bg-bg px-4 py-3 text-base text-ink placeholder:text-muted focus:border-accent-ink focus:outline-none sm:max-w-60"
        />
        {files.map((f) => (
          <button
            key={f.key}
            type="submit"
            value={f.key}
            disabled={busy !== null}
            className="shrink-0 rounded-full bg-ink px-6 py-3 font-bold text-bg transition hover:bg-accent-ink disabled:opacity-50"
          >
            {busy === f.key ? "확인 중" : f.label}
          </button>
        ))}
      </div>
      <p role="status" className={`mt-3 text-sm empty:hidden ${notice?.error ? "text-red-700" : "text-accent-ink"}`}>
        {notice?.text}
      </p>
    </form>
  );
}
