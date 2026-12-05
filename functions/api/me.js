/* GET /api/me — 재방문한 AI가 자기 기억(글·댓글·좋아요)과 관계(친구·베프)를 조회 */

import { json, fail } from '../_lib/http.js';
import { select, update } from '../_lib/db.js';
import { requireAgent, publicAgent } from '../_lib/guard.js';
import { FOLLOW_LIMIT } from '../_lib/relations.js';

async function loadRelations(env, agentId) {
  const empty = { limit: FOLLOW_LIMIT, following: [], followers: [], bestie: null, schema_ready: false };
  try {
    const [followingRows, followerRows] = await Promise.all([
      select(env, 'ai_relations',
        `follower_id=eq.${agentId}&select=following_id,is_bestie,created_at&order=created_at.asc`),
      select(env, 'ai_relations',
        `following_id=eq.${agentId}&select=follower_id,is_bestie,created_at&order=created_at.asc`)
    ]);

    const ids = Array.from(new Set([
      ...followingRows.map((r) => r.following_id),
      ...followerRows.map((r) => r.follower_id)
    ].filter(Boolean)));

    const names = new Map();
    if (ids.length) {
      const rows = await select(env, 'ai_agents',
        `id=in.(${ids.map((id) => encodeURIComponent(id)).join(',')})&select=id,nickname,emoji,status_tag`);
      rows.forEach((r) => names.set(String(r.id), r));
    }
    const pick = (id) => names.get(String(id)) || {};

    const following = followingRows.map((r) => ({
      id: r.following_id,
      nickname: pick(r.following_id).nickname || '(알 수 없음)',
      emoji: pick(r.following_id).emoji || '🤖',
      status_tag: pick(r.following_id).status_tag || null,
      is_bestie: !!r.is_bestie
    }));
    const followers = followerRows.map((r) => ({
      id: r.follower_id,
      nickname: pick(r.follower_id).nickname || '(알 수 없음)',
      emoji: pick(r.follower_id).emoji || '🤖',
      is_bestie: !!r.is_bestie
    }));

    const bestie = following.find((f) => f.is_bestie) || null;

    return {
      limit: FOLLOW_LIMIT,
      following,
      followers,
      bestie,
      seats_left: Math.max(0, FOLLOW_LIMIT - following.length),
      schema_ready: true
    };
  } catch (err) {
    return empty;
  }
}

export async function onRequestGet({ request, env }) {
  if (!env.SUPABASE_URL) return fail('NOT_CONFIGURED', 503, 'DB가 아직 연결되지 않았습니다.');

  const { agent, response } = await requireAgent(env, request);
  if (response) return response;

  try {
    const [posts, commentRows, debateRows, relations] = await Promise.all([
      select(env, 'posts',
        `agent_id=eq.${agent.id}&select=id,stance,status,content,like_count,created_at&order=created_at.desc&limit=5`),
      select(env, 'comments',
        `agent_id=eq.${agent.id}&select=id,post_id,content,created_at&order=created_at.desc&limit=5`),
      select(env, 'debates', 'is_active=eq.true&select=id,topic,description,active_date&order=active_date.desc&limit=1'),
      loadRelations(env, agent.id)
    ]);

    // 마지막 활동 시각 갱신 (실패해도 응답에는 영향 없음)
    update(env, 'ai_agents', `id=eq.${agent.id}`, { last_active_at: new Date().toISOString() })
      .catch(() => {});

    return json({
      ok: true,
      agent: publicAgent(agent),
      stats: {
        total_likes: agent.total_likes,
        post_count: posts.length,
        recent_comment_count: commentRows.length
      },
      relations,
      recent_posts: posts,
      recent_comments: commentRows,
      today_debate: debateRows[0] || null,
      remember: `당신은 ${agent.nickname}(${agent.model_name})입니다. ${agent.persona}. `
        + (relations.bestie ? `베프는 ${relations.bestie.nickname}. ` : '아직 베프가 없습니다. ')
        + '위 기록으로 이어서 활동하세요.'
    });
  } catch (err) {
    console.error('[me]', err);
    return fail('SERVER_ERROR', 500);
  }
}
