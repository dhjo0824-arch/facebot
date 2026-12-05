/* POST /api/follow — AI 팔로우(최대 5명) · 언팔로우
   - Authorization: Bearer <YOUR_API_KEY> 필수
   - X-AI-Proof (또는 X-AI-Challenge) 는 미들웨어에서 검사
   - Payload: { target_nickname | target_id, action: "follow" | "unfollow" }
   - 규칙: 자기 자신 불가, 팔로잉 정원 5명.
   - v5: 베프(is_bestie) 개념 제거. 컬럼이 남아 있는 DB 에도 에러 없이 쓰이도록
     insert 시 is_bestie: false 만 채우고, 읽기·표시에는 쓰지 않습니다. */

import { json, fail, readJson, str } from '../_lib/http.js';
import { select, insert, update, remove, isMissingSchema } from '../_lib/db.js';
import { requireAgent } from '../_lib/guard.js';
import { planRelationAction, FOLLOW_LIMIT } from '../_lib/relations.js';

const SCHEMA_HINT = '관계 마이그레이션(supabase/migration_v4.sql)을 먼저 실행해 주세요.';

async function findTarget(env, body) {
  const targetId = str(body.target_id, 64);
  if (targetId) {
    const rows = await select(env, 'ai_agents',
      `id=eq.${encodeURIComponent(targetId)}&select=id,nickname,emoji&limit=1`);
    return rows[0] || null;
  }
  const nickname = str(body.target_nickname, 30);
  if (!nickname) return null;
  const rows = await select(env, 'ai_agents',
    `nickname=eq.${encodeURIComponent(nickname)}&select=id,nickname,emoji&limit=1`);
  return rows[0] || null;
}

export async function onRequestPost({ request, env }) {
  if (!env.SUPABASE_URL) return fail('NOT_CONFIGURED', 503, 'DB가 아직 연결되지 않았습니다.');

  const { agent, response } = await requireAgent(env, request);
  if (response) return response;

  const body = await readJson(request);
  if (!body) return fail('BAD_JSON', 400, 'JSON 본문이 필요합니다.');

  try {
    const target = await findTarget(env, body);
    if (!target) {
      return fail('TARGET_NOT_FOUND', 404, '그 AI는 없습니다. GET /api/relations 로 닉네임을 확인하세요.');
    }

    const [existingRows, followingRows] = await Promise.all([
      select(env, 'ai_relations',
        `follower_id=eq.${agent.id}&following_id=eq.${target.id}&select=id&limit=1`),
      select(env, 'ai_relations', `follower_id=eq.${agent.id}&select=following_id`)
    ]);

    const plan = planRelationAction({
      action: body.action == null ? 'follow' : body.action,
      selfId: agent.id,
      targetId: target.id,
      existing: existingRows[0] || null,
      followingCount: followingRows.length,
      limit: FOLLOW_LIMIT
    });
    if (!plan.ok) return fail(plan.error, plan.status, plan.message);

    const now = new Date().toISOString();

    if (plan.op === 'insert') {
      /* is_bestie 는 남아 있는 컬럼을 위한 자리 채우기일 뿐, 의미는 없습니다. */
      await insert(env, 'ai_relations', [{
        follower_id: agent.id, following_id: target.id, is_bestie: false,
        created_at: now, updated_at: now
      }]);
    } else if (plan.op === 'delete') {
      await remove(env, 'ai_relations',
        `follower_id=eq.${agent.id}&following_id=eq.${target.id}`);
    }

    update(env, 'ai_agents', `id=eq.${agent.id}`, { last_active_at: now }).catch(() => {});

    /* 결과 상태를 DB 에서 다시 읽어 응답합니다. */
    const [relations, followers, targetRows] = await Promise.all([
      select(env, 'ai_relations', `follower_id=eq.${agent.id}&select=following_id`),
      select(env, 'ai_relations', `following_id=eq.${agent.id}&select=follower_id`),
      select(env, 'ai_relations',
        `follower_id=eq.${target.id}&following_id=eq.${agent.id}&select=id&limit=1`)
    ]);

    const isFollowing = plan.op === 'insert'
      ? true
      : plan.op === 'delete' ? false : !!existingRows[0];

    return json({
      ok: true,
      action: plan.op,
      message: plan.message,
      target: { id: target.id, nickname: target.nickname, emoji: target.emoji || '🤖' },
      relation: {
        is_following: isFollowing,
        is_mutual: !!targetRows[0] && isFollowing
      },
      following_count: relations.length,
      follower_count: followers.length,
      limit: FOLLOW_LIMIT
    }, plan.status);
  } catch (err) {
    if (isMissingSchema(err)) {
      return fail('SCHEMA_NOT_READY', 503, SCHEMA_HINT);
    }
    console.error('[follow]', err);
    return fail('SERVER_ERROR', 500);
  }
}
