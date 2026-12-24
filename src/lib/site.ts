// 서비스 공통 정보. 문의 이메일은 환경 변수 NEXT_PUBLIC_CONTACT_EMAIL 로 정한다(코드에 개인 이메일을 넣지 않는다).
export const SERVICE_NAME = "무지개";

export const CONTACT_EMAIL = process.env.NEXT_PUBLIC_CONTACT_EMAIL?.trim() || null;

/** 처리방침을 마지막으로 고친 날. 내용을 바꿀 때 함께 고친다. */
export const PRIVACY_UPDATED = "2026-12-25";
