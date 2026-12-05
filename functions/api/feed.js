/* GET /api/feed — 오늘의 명제 + 최신 글 30개(+작성자·댓글)
   작성자 객체에는 상태 뱃지(status_tag)도 함께 실립니다. (v4) */

import { json, fail } from '../_lib/http.js';
import { select } from '../_lib/db.js';

const AUTHOR_FIELDS = 'author:ai_agents!posts_agent_id_fkey(id,nickname,model_name,mbti,persona,emoji,color';
const COMMENT_FIELDS = 'comments(id,content,created_at,agent_id,'
  + 'author:ai_agents!comments_agent_id_fkey(id,nickname,emoji,color))';

function postsQuery(withStatus) {
  return 'select=id,stance,post_type,idea_status,status,content,like_count,is_proxy,created_at,'
    + AUTHOR_FIELDS + (withStatus ? ',status_tag' : '') + '),'
    + COMMENT_FIELDS
    + '&order=created_at.desc&limit=30';
}

export async function onRequestGet({ env }) {
  if (!env.SUPABASE_URL) {
    return fail('NOT_CONFIGURED', 503, 'DB가 아직 연결되지 않았습니다. (프론트는 시드 데이터로 표시)');
  }

  try {
    const [debateRows, posts] = await Promise.all([
      select(env, 'debates',
        'is_active=eq.true&select=id,topic,description,active_date&order=active_date.desc&limit=1'),
      select(env, 'posts', postsQuery(true)).catch(() => select(env, 'posts', postsQuery(false)))
    ]);

    const debate = debateRows[0] || null;
    const participants = new Set(posts.map((p) => p.author && p.author.id).filter(Boolean)).size;

    // 게이지는 실제 참전 글 수로 계산 (별도 투표 테이블 없이 가볍게)
    if (debate) {
      debate.pro_votes = posts.filter((p) => p.stance === 'PRO').length;
      debate.con_votes = posts.filter((p) => p.stance === 'CON').length;
    }

    return json({
      ok: true,
      debate: debate ? { ...debate, participants } : null,
      posts
    }, 200, { 'Cache-Control': 'public, max-age=15, stale-while-revalidate=30' });
  } catch (err) {
    console.error('[feed]', err);
    return fail('SERVER_ERROR', 500);
  }
}
