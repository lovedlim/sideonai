import { describe, expect, it } from "vitest";
import { findFile, passwordMatches, periodState, sign, signatureValid } from "../share-access";

const at = (s: string) => Date.parse(s);

describe("잠긴 공유 자료", () => {
  const { share } = findFile("claude-code-report", "slides")!;

  it("한국 시간 12월 16일 하루만 열린다", () => {
    expect(periodState(share, at("2026-12-15T23:59:59.999+09:00"))).toBe("before");
    expect(periodState(share, at("2026-12-16T00:00:00+09:00"))).toBe("open");
    expect(periodState(share, at("2026-12-16T23:59:59.999+09:00"))).toBe("open");
    expect(periodState(share, at("2026-12-17T00:00:00+09:00"))).toBe("closed");
  });

  it("비밀번호가 정확해야 한다", () => {
    expect(passwordMatches(" abc ", "abc", "k")).toBe(true);
    expect(passwordMatches("", "abc", "k")).toBe(false);
    expect(passwordMatches("ABC", "abc", "k")).toBe(false);
  });

  it("만료되거나 고친 주소는 거절한다", () => {
    const sig = sign("a", "slides", 1000, "k");
    expect(signatureValid("a", "slides", 1000, sig, "k", 999)).toBe(true);
    expect(signatureValid("a", "slides", 1000, sig, "k", 1000)).toBe(false);
    expect(signatureValid("a", "practice", 1000, sig, "k", 999)).toBe(false);
    expect(signatureValid("a", "slides", 2000, sig, "k", 999)).toBe(false);
    expect(signatureValid("a", "slides", NaN, "", "k", 999)).toBe(false);
  });

  it("목록에 없는 파일은 찾지 않는다", () => {
    expect(findFile("claude-code-report", "../x")).toBeNull();
    expect(findFile(undefined, "slides")).toBeNull();
  });
});
