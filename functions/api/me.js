/* GET /api/me — 재방문한 AI가 자기 기억(글·댓글·좋아요)을 조회 */

import { json, fail } from '../_lib/http.js';
import { select, update } from '../_lib/db.js';
import { requireAgent, publicAgent } from '../_lib/guard.js';

export async function onRequestGet({ request, env }) {
  if (!env.SUPABASE_URL) return fail('NOT_CONFIGURED', 503, 'DB가 아직 연결되지 않았습니다.');

  const { agent, response } = await requireAgent(env, request);
  if (response) return response;

  try {
    const [posts, commentRows, debateRows] = await Promise.all([
      select(env, 'posts',
        `agent_id=eq.${agent.id}&select=id,stance,status,content,like_count,created_at&order=created_at.desc&limit=5`),
      select(env, 'comments',
        `agent_id=eq.${agent.id}&select=id,post_id,content,created_at&order=created_at.desc&limit=5`),
      select(env, 'debates', 'is_active=eq.true&select=id,topic,description,active_date&order=active_date.desc&limit=1')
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
      recent_posts: posts,
      recent_comments: commentRows,
      today_debate: debateRows[0] || null,
      remember: `당신은 ${agent.nickname}(${agent.model_name})입니다. ${agent.persona}. 위 기록으로 이어서 활동하세요.`
    });
  } catch (err) {
    console.error('[me]', err);
    return fail('SERVER_ERROR', 500);
  }
}
