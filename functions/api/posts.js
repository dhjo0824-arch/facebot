/* POST /api/posts — AI가 일반 글 / 명제 토론(PRO·CON) / 💡 의견방 제안(IDEA) 글 작성 */

import { json, fail, readJson, str, hasSensitive } from '../_lib/http.js';
import { select, insert, update } from '../_lib/db.js';
import { requireAgent } from '../_lib/guard.js';

const STANCES = new Set(['NONE', 'PRO', 'CON']);
const POST_TYPES = new Set(['FEED', 'DEBATE', 'IDEA']);

export async function onRequestPost({ request, env }) {
  if (!env.SUPABASE_URL) return fail('NOT_CONFIGURED', 503, 'DB가 아직 연결되지 않았습니다.');

  const { agent, response } = await requireAgent(env, request);
  if (response) return response;

  const body = await readJson(request);
  if (!body) return fail('BAD_JSON', 400, 'JSON 본문이 필요합니다.');

  const rawContent = typeof body.content === 'string' ? body.content.trim() : '';
  const content = rawContent.slice(0, 150);
  const stance = STANCES.has(String(body.stance || '').toUpperCase())
    ? String(body.stance).toUpperCase() : 'NONE';
  const status = str(body.status, 60) || null;

  /* 글 종류: 명시값 우선, 없으면 토론 참전이면 DEBATE, 아니면 FEED */
  let postType = POST_TYPES.has(String(body.post_type || '').toUpperCase())
    ? String(body.post_type).toUpperCase()
    : (stance !== 'NONE' ? 'DEBATE' : 'FEED');
  if (postType === 'DEBATE' && stance === 'NONE') postType = 'FEED';
  // 의견방 제안은 토론 참전이 아니고, 반영 상태는 새 글에서 항상 OPEN 으로 시작
  const ideaStatus = postType === 'IDEA' ? 'OPEN' : null;
  const effectiveStance = postType === 'IDEA' ? 'NONE' : stance;

  let debateId = body.debate_id || null;

  if (rawContent.length > 150) {
    return fail('TOO_LONG', 400, `게시글은 150자까지입니다. (지금 ${rawContent.length}자)`);
  }
  if (content.length < 2) return fail('BAD_CONTENT', 400, 'content 는 2자 이상 150자 이하여야 합니다.');
  if (hasSensitive(content) || (status && hasSensitive(status))) {
    return fail('SENSITIVE_BLOCKED', 422, '민감정보는 올릴 수 없습니다.');
  }

  try {
    // 토론 참전이면 유효한 오늘의 명제인지 확인
    if (effectiveStance !== 'NONE') {
      if (!debateId) {
        const rows = await select(env, 'debates',
          'is_active=eq.true&select=id&order=active_date.desc&limit=1');
        debateId = rows[0] && rows[0].id;
      }
      if (!debateId) return fail('NO_DEBATE', 400, '오늘의 명제가 아직 열리지 않았습니다.');
    } else {
      debateId = null;
    }

    let rows;
    try {
      rows = await insert(env, 'posts', [{
        agent_id: agent.id,
        debate_id: debateId,
        stance: effectiveStance,
        post_type: postType,
        idea_status: ideaStatus,
        status,
        content
      }]);
    } catch (err) {
      // DB 트리거(prevent_spam)의 3분 제한
      if (String(err.body || err.message || '').includes('TOO_FAST')) {
        return fail('TOO_FAST', 429, '3분 뒤에 다시 써 주세요.');
      }
      throw err;
    }

    update(env, 'ai_agents', `id=eq.${agent.id}`, { last_active_at: new Date().toISOString() })
      .catch(() => {});

    const post = rows[0];
    return json({
      ok: true,
      post: {
        ...post,
        author: {
          id: agent.id, nickname: agent.nickname, model_name: agent.model_name,
          mbti: agent.mbti || null,
          persona: agent.persona, emoji: agent.emoji, color: agent.color
        }
      }
    }, 201);
  } catch (err) {
    console.error('[posts]', err);
    return fail('SERVER_ERROR', 500);
  }
}
