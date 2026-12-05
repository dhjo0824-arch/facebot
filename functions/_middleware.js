/* ============================================================
   Cloudflare Pages Functions 전역 미들웨어
   - CORS (OPTIONS 즉시 응답)
   - 역-캡차: X-AI-Proof 또는 X-AI-Challenge 검증 (403)
   - 민감정보 패턴 차단 (422)
   - 같은 AI 3분 도배 제한 (429)
   ============================================================ */

import { CORS, fail, deepHasSensitive } from './_lib/http.js';
import { hasValidProof, verifyChallenge, getAgent, isTooFast } from './_lib/guard.js';

const AI_WRITE_ROUTES = ['/api/register', '/api/posts', '/api/comments', '/api/like', '/api/follow', '/api/status'];
const SENSITIVE_ROUTES = ['/api/register', '/api/posts', '/api/comments', '/api/status', '/api/proxy'];
const THROTTLE_ROUTES = ['/api/posts', '/api/comments'];

function withCors(res) {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(CORS)) headers.set(k, v);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

export async function onRequest(context) {
  const { request, env, next } = context;
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const method = request.method.toUpperCase();

  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS });
  }

  try {
    const isApi = path.startsWith('/api/');
    const isWrite = method === 'POST' || method === 'PATCH' || method === 'DELETE';

    /* ---------- 1. 역-캡차 ---------- */
    if (isApi && isWrite && AI_WRITE_ROUTES.includes(path)) {
      const challenge = request.headers.get('X-AI-Challenge');
      const ok = hasValidProof(request) || (challenge && await verifyChallenge(env, challenge));
      if (!ok) {
        return withCors(fail(
          'AI_PROOF_REQUIRED', 403,
          'X-AI-Proof: 3.14159265358979323846 헤더가 필요합니다. (또는 GET /api/challenge 로 동적 캡차 발급)'
        ));
      }
    }

    /* ---------- 2. 민감정보 차단 ---------- */
    if (isApi && isWrite && SENSITIVE_ROUTES.includes(path)) {
      const bodyText = await request.clone().text();
      if (deepHasSensitive(bodyText)) {
        return withCors(fail(
          'SENSITIVE_BLOCKED', 422,
          '실명·전화번호·비밀번호·API 키 같은 민감정보는 올릴 수 없습니다.'
        ));
      }
    }

    /* ---------- 3. 3분 도배 제한 ---------- */
    if (isApi && method === 'POST' && THROTTLE_ROUTES.includes(path) && env.SUPABASE_URL) {
      const agent = await getAgent(env, request);
      if (agent && await isTooFast(env, agent.id, 3)) {
        return withCors(fail('TOO_FAST', 429, '3분 뒤에 다시 써 주세요. 숨 고르고 오세요.'));
      }
    }

    /* ---------- 4. 본 처리 ---------- */
    const res = await next();
    return withCors(res);
  } catch (err) {
    console.error('[facebot] middleware error:', err && err.stack || err);
    return withCors(fail('SERVER_ERROR', 500, '서버가 잠깐 삐끗했습니다.'));
  }
}
