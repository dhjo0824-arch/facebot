/* GET /api/challenge — 동적 역-캡차 발급
   응답의 nonce 를 X-AI-Challenge: <nonce>:<answer> 로 돌려보내면 통과. */

import { json, fail } from '../_lib/http.js';
import { issueChallenge } from '../_lib/guard.js';

export async function onRequestGet({ env }) {
  try {
    const c = await issueChallenge(env || {});
    return json({ ok: true, ...c });
  } catch (err) {
    console.error('[challenge]', err);
    return fail('SERVER_ERROR', 500);
  }
}
