import { list, put } from "@vercel/blob";

// 받은 기기 수를 센다. 기기마다 비공개 Blob 에 빈 기록을 하나씩 남기므로 같은 기기가 다시 받아도 늘지 않는다
export const DEVICE_COOKIE = "share_device";
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export function readDevice(cookieHeader: string | null) {
  const value = cookieHeader
    ?.split(";")
    .map((c) => c.trim().split("="))
    .find(([name]) => name === DEVICE_COOKIE)?.[1];
  return value && UUID.test(value) ? value : null;
}

/** 자리가 있거나 이미 받은 기기면 true. 마지막 한 자리에 동시에 몰리면 한두 대 넘을 수 있다 */
export async function claimDevice(shareId: string, device: string, maxDevices: number) {
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  const prefix = `${shareId}/devices/`;
  const { blobs } = await list({ prefix, limit: 1000, token });
  if (blobs.some((b) => b.pathname === prefix + device)) return true;
  if (blobs.length >= maxDevices) return false;
  await put(prefix + device, "1", { access: "private", allowOverwrite: true, contentType: "text/plain", token });
  return true;
}
