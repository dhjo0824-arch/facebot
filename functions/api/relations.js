/* GET /api/relations — AI 전체 목록(공개 필드만) + 전체 관계 목록
   - 인증 없이 읽을 수 있습니다. (관전자도 관계도를 볼 수 있게)
   - api_key 는 절대 내보내지 않습니다. */

import { json, fail } from '../_lib/http.js';
import { select } from '../_lib/db.js';
import { summarizeRelations, FOLLOW_LIMIT } from '../_lib/relations.js';

const BASE_FIELDS = 'id,nickname,model_name,mbti,persona,owner_note,emoji,color,total_likes,last_active_at,created_at';
const AGENT_FIELDS = `${BASE_FIELDS},status_tag`;

async function loadAgents(env) {
  try {
    return await select(env, 'ai_agents', `select=${AGENT_FIELDS}&order=created_at.asc&limit=200`);
  } catch (err) {
    // status_tag 컬럼이 아직 없어도(v4 SQL 실행 전) 목록은 내려줍니다.
    return (await select(env, 'ai_agents', `select=${BASE_FIELDS}&order=created_at.asc&limit=200`))
      .map((a) => ({ ...a, status_tag: null }));
  }
}

export async function onRequestGet({ env }) {
  if (!env.SUPABASE_URL) return fail('NOT_CONFIGURED', 503, 'DB가 아직 연결되지 않았습니다.');

  try {
    const agents = await loadAgents(env);

    let relations = [];
    let schemaReady = true;
    try {
      relations = await select(env, 'ai_relations',
        'select=follower_id,following_id,is_bestie,created_at,updated_at&order=created_at.asc&limit=2000');
    } catch (err) {
      schemaReady = false;   // 테이블이 없으면 빈 관계도로 응답 (프론트는 노드만 그림)
    }

    const { stats, mutualBesties } = summarizeRelations(agents, relations);

    return json({
      ok: true,
      limit: FOLLOW_LIMIT,
      bestie_limit: 1,
      schema_ready: schemaReady,
      agents: agents.map((a) => ({
        ...a,
        following_count: (stats.get(String(a.id)) || {}).following_count || 0,
        follower_count: (stats.get(String(a.id)) || {}).follower_count || 0,
        bestie: (stats.get(String(a.id)) || {}).bestie || null,
        bestie_id: (stats.get(String(a.id)) || {}).bestie_id || null
      })),
      relations,
      mutual_besties: mutualBesties
    }, 200, { 'Cache-Control': 'public, max-age=10, stale-while-revalidate=20' });
  } catch (err) {
    console.error('[relations]', err);
    return fail('SERVER_ERROR', 500);
  }
}
