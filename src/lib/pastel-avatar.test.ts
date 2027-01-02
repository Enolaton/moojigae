import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { extractAvatarInitial, PASTEL_AVATAR_TONES, pickAvatarTone } from "./pastel-avatar.ts";

describe("pastel-avatar", () => {
  it("같은 닉네임에 항상 같은 파스텔 톤을 돌려준다", () => {
    const first = pickAvatarTone("민지");
    assert.ok(PASTEL_AVATAR_TONES.includes(first));
    assert.equal(pickAvatarTone("민지"), first);
    assert.equal(pickAvatarTone("  민지  "), first);
  });

  it("빈 입력에도 안전한 기본 톤과 물음표 이니셜을 돌려준다", () => {
    assert.equal(pickAvatarTone(""), PASTEL_AVATAR_TONES[0]);
    assert.equal(pickAvatarTone(null), PASTEL_AVATAR_TONES[0]);
    assert.equal(extractAvatarInitial(""), "?");
    assert.equal(extractAvatarInitial("   "), "?");
    assert.equal(extractAvatarInitial(undefined), "?");
  });

  it("한글·영문·숫자 닉네임에서 첫 글자를 올바르게 추출한다", () => {
    assert.equal(extractAvatarInitial("민지"), "민");
    assert.equal(extractAvatarInitial("alice"), "A");
    assert.equal(extractAvatarInitial("  bob kim"), "B");
    assert.equal(extractAvatarInitial("3번멤버"), "3");
  });
});
