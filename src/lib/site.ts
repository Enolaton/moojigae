// 서비스 공통 정보. 문의 이메일은 환경 변수 NEXT_PUBLIC_CONTACT_EMAIL 로 정한다(코드에 개인 이메일을 넣지 않는다).
export const SERVICE_NAME = "무지개";

export const CONTACT_EMAIL = process.env.NEXT_PUBLIC_CONTACT_EMAIL?.trim() || null;

/**
 * 추천 결과 공유 링크(/r/[추천 id]). MVP 에서는 끈다.
 * 다시 켤 때는 true 로 바꾸고, DB 함수 get_shared_recommendation 의 실행 권한을 다시 주는 마이그레이션을 함께 적용한다.
 */
export const SHARE_ENABLED: boolean = false;

/** 처리방침을 마지막으로 고친 날. 내용을 바꿀 때 함께 고친다. */
export const PRIVACY_UPDATED = "2026-12-25";
