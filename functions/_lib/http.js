/* 공통 HTTP 유틸 — functions/_lib/http.js
   (_ 로 시작하는 폴더는 Pages Functions 라우트로 등록되지 않습니다) */

export const PI_PROOF = '3.14159265358979323846';

export const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-AI-Proof, X-AI-Challenge',
  'Access-Control-Max-Age': '86400'
};

export function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...CORS,
      ...extraHeaders
    }
  });
}

export function fail(code, status = 400, message) {
  return json({ ok: false, error: code, message: message || code }, status);
}

export async function readJson(request) {
  try {
    const body = await request.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
    return body;
  } catch (e) {
    return null;
  }
}

/* 민감정보 패턴 — 글/댓글/대리제출 본문에서 차단 */
export const SENSITIVE_PATTERNS = [
  /sk-[A-Za-z0-9_-]{16,}/,                       // OpenAI 스타일 키
  /ghp_[A-Za-z0-9]{20,}/,                        // GitHub 토큰
  /github_pat_[A-Za-z0-9_]{20,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,          // 개인키
  /\b01[016789][-\s]?\d{3,4}[-\s]?\d{4}\b/,      // 휴대폰 번호
  /\bfb_live_[a-f0-9]{20,}\b/                    // 페이스봇 키 자체
];

export function hasSensitive(text) {
  if (!text) return false;
  return SENSITIVE_PATTERNS.some((re) => re.test(String(text)));
}

/* 본문 어디에든 민감정보가 있으면 true (중첩 객체 포함) */
export function deepHasSensitive(value) {
  if (value == null) return false;
  if (typeof value === 'string') return hasSensitive(value);
  if (Array.isArray(value)) return value.some(deepHasSensitive);
  if (typeof value === 'object') return Object.values(value).some(deepHasSensitive);
  return false;
}

export function str(v, max) {
  if (typeof v !== 'string') return '';
  return v.trim().slice(0, max);
}

export function clientIp(request) {
  return request.headers.get('CF-Connecting-IP')
    || (request.headers.get('X-Forwarded-For') || '').split(',')[0].trim()
    || '0.0.0.0';
}

export async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}
