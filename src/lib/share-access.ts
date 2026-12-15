import { createHmac, timingSafeEqual } from "node:crypto";
import { shares, type LockedShare } from "../data/shares";

// 잠긴 공유 자료의 기간·비밀번호·내려받기 주소 검사. 모두 서버에서만 쓴다
export const LINK_TTL_MS = 2 * 60 * 1000;

export function findShare(id: unknown) {
  return shares.find((s): s is LockedShare => "files" in s && s.id === id);
}

export function findFile(id: unknown, key: unknown) {
  const share = findShare(id);
  const file = share?.files.find((f) => f.key === key);
  return share && file ? { share, file } : null;
}

export function periodState(share: Pick<LockedShare, "from" | "until">, now: number) {
  if (now < Date.parse(share.from)) return "before";
  return now < Date.parse(share.until) ? "open" : "closed";
}

const mac = (secret: string, text: string) => createHmac("sha256", secret).update(text).digest();

export function passwordMatches(input: string, expected: string, secret: string) {
  return timingSafeEqual(mac(secret, input.trim()), mac(secret, expected));
}

export function sign(id: string, key: string, exp: number, secret: string) {
  return mac(secret, `${id}/${key}/${exp}`).toString("hex");
}

export function signatureValid(id: string, key: string, exp: number, sig: string, secret: string, now: number) {
  if (!Number.isSafeInteger(exp) || exp <= now || !/^[0-9a-f]{64}$/.test(sig)) return false;
  return timingSafeEqual(Buffer.from(sig, "hex"), mac(secret, `${id}/${key}/${exp}`));
}
