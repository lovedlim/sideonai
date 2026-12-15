import { get } from "@vercel/blob";
import { findFile, findShare, LINK_TTL_MS, passwordMatches, periodState, sign, signatureValid } from "@/lib/share-access";
import { claimDevice, DEVICE_COOKIE, readDevice } from "@/lib/share-quota";

// POST: 기간과 비밀번호를 확인한다. file 이 있으면 기기 수를 세고 2분짜리 내려받기 주소를 준다
// GET: 그 주소를 다시 확인하고 비공개 Blob 의 파일을 흘려보낸다
export const preferredRegion = "icn1";
export const maxDuration = 300;

const noStore = { "Cache-Control": "private, no-store" };
const fail = (status: number, message: string) => Response.json({ message }, { status, headers: noStore });

const periodError = (state: "before" | "closed", label: string) =>
  fail(403, state === "before" ? `아직 받을 수 없습니다. ${label}만 열립니다.` : "다운로드 기간이 끝났습니다.");

export async function POST(request: Request) {
  const password = process.env.SHARE_PASSWORD;
  const secret = process.env.SHARE_SIGNING_SECRET;
  if (!password || !secret) return fail(500, "다운로드 설정에 문제가 있습니다. 강사에게 알려 주세요.");

  const body = await request.json().catch(() => null);
  const share = findShare(body?.id);
  if (!share || typeof body.password !== "string") return fail(400, "잘못된 요청입니다.");

  const now = Date.now();
  const state = periodState(share, now);
  if (state !== "open") return periodError(state, share.periodLabel);
  if (!passwordMatches(body.password, password, secret)) return fail(401, "비밀번호가 맞지 않습니다.");
  if (body.file === undefined) return Response.json({ ok: true }, { headers: noStore });

  const file = findFile(share.id, body.file)?.file;
  if (!file) return fail(400, "잘못된 요청입니다.");

  const device = readDevice(request.headers.get("cookie")) ?? crypto.randomUUID();
  try {
    if (!(await claimDevice(share.id, device, share.maxDevices))) {
      return fail(403, "받을 수 있는 인원이 모두 찼습니다. 강사에게 알려 주세요.");
    }
  } catch (error) {
    console.error("share quota", error);
    return fail(503, "잠시 문제가 생겼습니다. 조금 뒤 다시 시도해 주세요.");
  }

  const exp = now + LINK_TTL_MS;
  const query = new URLSearchParams({
    id: share.id,
    file: file.key,
    exp: String(exp),
    sig: sign(share.id, file.key, exp, secret),
  });
  return Response.json({ url: `/api/share/download?${query}` }, {
    headers: {
      ...noStore,
      "Set-Cookie": `${DEVICE_COOKIE}=${device}; Path=/api/share; Max-Age=172800; HttpOnly; Secure; SameSite=Lax`,
    },
  });
}

export async function GET(request: Request) {
  const secret = process.env.SHARE_SIGNING_SECRET;
  if (!secret) return fail(500, "다운로드 설정에 문제가 있습니다. 강사에게 알려 주세요.");

  const q = new URL(request.url).searchParams;
  const found = findFile(q.get("id"), q.get("file"));
  if (!found) return fail(404, "자료를 찾을 수 없습니다.");

  const { share, file } = found;
  const now = Date.now();
  const state = periodState(share, now);
  if (state !== "open") return periodError(state, share.periodLabel);
  if (!signatureValid(share.id, file.key, Number(q.get("exp")), q.get("sig") ?? "", secret, now)) {
    return fail(403, "주소가 만료됐습니다. 공유 페이지에서 비밀번호를 다시 입력해 주세요.");
  }

  const blob = await get(file.pathname, { access: "private", token: process.env.BLOB_READ_WRITE_TOKEN });
  if (!blob || blob.statusCode !== 200) return fail(404, "자료를 찾을 수 없습니다.");
  return new Response(blob.stream, {
    headers: {
      ...noStore,
      "Content-Type": blob.blob.contentType,
      "Content-Length": String(blob.blob.size),
      "Content-Disposition": `attachment; filename="${file.pathname.split("/").pop()}"; filename*=UTF-8''${encodeURIComponent(file.filename)}`,
    },
  });
}
