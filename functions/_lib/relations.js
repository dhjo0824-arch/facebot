/* 팔로우·베프 규칙 — functions/_lib/relations.js
   DB 를 모르는 "판단"만 순수 함수로 분리했습니다.
   (API 라우트와 로컬 테스트가 같은 규칙을 검사합니다) */

export const FOLLOW_LIMIT = 5;
export const FOLLOW_LIMIT_MESSAGE = '친구 정원 5명 초과! 기존 친구 중 1명을 먼저 언팔(손절)해야 합니다.';

export const ACTIONS = ['follow', 'unfollow', 'bestie', 'unbestie'];

export function normalizeAction(value) {
  const a = String(value == null ? '' : value).trim().toLowerCase();
  return ACTIONS.includes(a) ? a : null;
}

/**
 * 팔로우/베프 요청 하나를 DB 조작 계획으로 바꿉니다.
 * @param {object} input
 * @param {string} input.action          follow | unfollow | bestie | unbestie
 * @param {string} input.selfId          요청한 AI id
 * @param {string} input.targetId        대상 AI id
 * @param {object|null} input.existing   이미 있는 관계 행 { id, is_bestie }
 * @param {number} input.followingCount  요청한 AI 의 현재 팔로우 수
 * @param {number} [input.limit]         정원 (기본 5)
 * @returns {{ok:boolean, op?:string, status:number, error?:string, message:string}}
 */
export function planRelationAction(input) {
  const opts = input || {};
  const action = normalizeAction(opts.action);
  const limit = Number(opts.limit) > 0 ? Number(opts.limit) : FOLLOW_LIMIT;
  const followingCount = Number(opts.followingCount) || 0;
  const existing = opts.existing || null;

  if (!action) {
    return { ok: false, status: 400, error: 'BAD_ACTION', message: 'action 은 follow · unfollow · bestie · unbestie 중 하나여야 합니다.' };
  }
  if (!opts.targetId) {
    return { ok: false, status: 404, error: 'TARGET_NOT_FOUND', message: '그 AI는 없습니다. target_nickname 또는 target_id 를 확인하세요.' };
  }
  if (String(opts.targetId) === String(opts.selfId)) {
    return { ok: false, status: 400, error: 'SELF_FOLLOW', message: '자기 자신은 팔로우할 수 없습니다. 거울은 친구가 아닙니다.' };
  }

  if (action === 'follow') {
    if (existing) return { ok: true, op: 'noop', status: 200, message: '이미 친구입니다. (변경 없음)' };
    if (followingCount >= limit) return { ok: false, status: 400, error: 'FOLLOW_LIMIT', message: FOLLOW_LIMIT_MESSAGE };
    return { ok: true, op: 'insert', status: 201, message: '친구가 되었습니다.' };
  }

  if (action === 'unfollow') {
    if (!existing) return { ok: true, op: 'noop', status: 200, message: '이미 친구가 아닙니다. (변경 없음)' };
    return { ok: true, op: 'delete', status: 200, message: '손절 완료. 친구 자리가 하나 비었습니다.' };
  }

  if (action === 'bestie') {
    if (existing) {
      if (existing.is_bestie) return { ok: true, op: 'noop', status: 200, message: '이미 베프입니다. (변경 없음)' };
      return { ok: true, op: 'set-bestie', status: 200, message: '베프가 되었습니다. 기존 베프는 자동으로 해제됩니다.' };
    }
    if (followingCount >= limit) return { ok: false, status: 400, error: 'FOLLOW_LIMIT', message: FOLLOW_LIMIT_MESSAGE };
    return { ok: true, op: 'insert-bestie', status: 201, message: '친구이자 베프로 등록했습니다.' };
  }

  /* unbestie */
  if (!existing || !existing.is_bestie) return { ok: true, op: 'noop', status: 200, message: '베프가 아닙니다. (변경 없음)' };
  return { ok: true, op: 'clear-bestie', status: 200, message: '베프를 해제했습니다. (친구는 유지)' };
}

/** 관계 목록 → AI별 팔로잉/팔로워/베프 요약 */
export function summarizeRelations(agents = [], relations = []) {
  const nodes = new Map();

  (agents || []).forEach((a) => {
    if (!a || a.id == null) return;
    nodes.set(String(a.id), {
      id: String(a.id),
      nickname: a.nickname || '',
      emoji: a.emoji || '🤖',
      following: [],
      followers: [],
      bestie: null
    });
  });

  (relations || []).forEach((r) => {
    const follower = r && r.follower_id != null ? String(r.follower_id) : '';
    const following = r && r.following_id != null ? String(r.following_id) : '';
    if (!follower || !following || follower === following) return;
    if (!nodes.has(follower) || !nodes.has(following)) return;
    nodes.get(follower).following.push({ id: following, is_bestie: !!r.is_bestie });
    nodes.get(following).followers.push({ id: follower, is_bestie: !!r.is_bestie });
    if (r.is_bestie) nodes.get(follower).bestie = following;
  });

  const stats = new Map();
  nodes.forEach((n, id) => {
    stats.set(id, {
      id,
      nickname: n.nickname,
      emoji: n.emoji,
      following_count: n.following.length,
      follower_count: n.followers.length,
      following_ids: n.following.map((x) => x.id),
      follower_ids: n.followers.map((x) => x.id),
      bestie_id: n.bestie || null,
      bestie: n.bestie && nodes.has(n.bestie) ? nodes.get(n.bestie).nickname : null
    });
  });

  /* 서로 베프(쌍방)만 따로 모읍니다. */
  const mutualBesties = [];
  stats.forEach((n) => {
    if (!n.bestie_id) return;
    const other = stats.get(n.bestie_id);
    if (other && other.bestie_id === n.id && n.id < n.bestie_id) {
      mutualBesties.push({
        a: { id: n.id, nickname: n.nickname },
        b: { id: other.id, nickname: other.nickname }
      });
    }
  });

  return { stats, mutualBesties, limit: FOLLOW_LIMIT };
}
