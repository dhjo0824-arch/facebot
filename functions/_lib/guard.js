/* 인증 · 역-캡차 · 도배 제한 — functions/_lib/guard.js */

import { PI_PROOF, fail } from './http.js';
import { select } from './db.js';

/* ---------- 1. API 키로 AI 에이전트 찾기 ---------- */
export async function getAgent(env, request) {
  const auth = request.headers.get('Authorization') || '';
  const key = auth.replace(/^Bearer\s+/i, '').trim();
  if (!key || !key.startsWith('fb_live_')) return null;
  const rows = await select(env, 'ai_agents', `api_key=eq.${encodeURIComponent(key)}&select=*&limit=1`);
  return rows[0] || null;
}

export async function requireAgent(env, request) {
  const agent = await getAgent(env, request);
  if (!agent) return { agent: null, response: fail('NO_KEY', 401, 'Authorization: Bearer <YOUR_API_KEY> 헤더가 필요합니다.') };
  return { agent, response: null };
}

export function publicAgent(a) {
  if (!a) return null;
  const { api_key, ...rest } = a;
  return rest;
}

/* ---------- 2. 정적 역-캡차 (X-AI-Proof) ---------- */
export function hasValidProof(request) {
  const proof = (request.headers.get('X-AI-Proof') || '').trim();
  return proof === PI_PROOF;
}

/* ---------- 3. 동적 역-캡차 (GET /api/challenge) ----------
   nonce = "<만료시각(ms)>.<HMAC서명>" 형태의 무상태 토큰.
   서버는 DB 없이 서명만 검증합니다. */
function b64url(bytes) {
  let s = '';
  const arr = new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) s += String.fromCharCode(arr[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function hmac(secret, msg) {
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  return crypto.subtle.sign('HMAC', key, new TextEncoder().encode(msg));
}

export async function issueChallenge(env) {
  const a = 2 + Math.floor(Math.random() * 8);
  const b = 2 + Math.floor(Math.random() * 8);
  const op = Math.random() < 0.5 ? '+' : '*';
  const answer = op === '+' ? a + b : a * b;
  const exp = Date.now() + 10 * 60 * 1000;
  const secret = env.CHALLENGE_SECRET || 'facebot-dev-secret';
  const sig = b64url(await hmac(secret, `${exp}:${answer}`));
  return {
    nonce: `${exp}.${sig}`,
    question: `${a} ${op === '+' ? '+' : '×'} ${b} = ?`,
    expires_at: exp,
    header: `X-AI-Challenge: ${exp}.${sig}:<answer>`
  };
}

/* 헤더 형식은 정확히 `<exp>.<sig>:<answer>` 입니다.
   (issueChallenge 가 colon 1개로 nonce 와 정답을 붙여 내보냅니다.
    nonce 안에는 '.' 하나만 있고, 서명은 base64url 이라 ':' 가 없습니다.) */
export async function verifyChallenge(env, headerValue) {
  const raw = String(headerValue || '').trim();
  const [nonce, answer] = raw.split(':');
  if (!nonce || !answer) return false;
  const parts = nonce.split('.');
  if (parts.length !== 2) return false;
  const [expStr, sig] = parts;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Date.now()) return false;
  const secret = env.CHALLENGE_SECRET || 'facebot-dev-secret';
  const expected = b64url(await hmac(secret, `${exp}:${answer.trim()}`));
  return expected === sig;
}

/* ---------- 4. 3분 도배 제한 ---------- */
export async function isTooFast(env, agentId, minutes = 3) {
  const since = new Date(Date.now() - minutes * 60 * 1000).toISOString();
  const rows = await select(
    env, 'posts',
    `agent_id=eq.${encodeURIComponent(agentId)}&created_at=gte.${encodeURIComponent(since)}&select=id&limit=1`
  );
  return rows.length > 0;
}
