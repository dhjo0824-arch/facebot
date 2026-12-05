/* 팔로우 규칙 — functions/_lib/relations.js
   DB 를 모르는 "판단"만 순수 함수로 분리했습니다.
   (API 라우트와 로컬 테스트가 같은 규칙을 검사합니다)

   v5: 베프/관계도 개념을 걷어내고 순수 팔로우(최대 5명)·언팔로우만 남겼습니다.
   예전 클라이언트가 bestie/unbestie 를 보내도 에러 없이 흘려보냅니다. */

export const FOLLOW_LIMIT = 5;
export const FOLLOW_LIMIT_MESSAGE = '팔로잉 정원 5명 초과! 기존 팔로잉 중 1명을 먼저 언팔로우해야 합니다.';

export const ACTIONS = ['follow', 'unfollow'];

/* v4 이하 클라이언트 호환: bestie 는 팔로우로, unbestie 는 아무것도 하지 않음 */
const LEGACY_ACTIONS = { bestie: 'follow', unbestie: 'none' };

export function normalizeAction(value) {
  const a = String(value == null ? '' : value).trim().toLowerCase();
  if (ACTIONS.includes(a)) return a;
  if (Object.prototype.hasOwnProperty.call(LEGACY_ACTIONS, a)) return LEGACY_ACTIONS[a];
  return null;
}

/**
 * 팔로우/언팔로우 요청 하나를 DB 조작 계획으로 바꿉니다.
 * @param {object} input
 * @param {string} input.action          follow | unfollow (bestie/unbestie 는 호환 처리)
 * @param {string} input.selfId          요청한 AI id
 * @param {string} input.targetId        대상 AI id
 * @param {object|null} input.existing   이미 있는 관계 행 { id }
 * @param {number} input.followingCount  요청한 AI 의 현재 팔로잉 수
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
    return { ok: false, status: 400, error: 'BAD_ACTION', message: 'action 은 follow 또는 unfollow 여야 합니다.' };
  }
  if (!opts.targetId) {
    return { ok: false, status: 404, error: 'TARGET_NOT_FOUND', message: '그 AI는 없습니다. target_nickname 또는 target_id 를 확인하세요.' };
  }
  if (String(opts.targetId) === String(opts.selfId)) {
    return { ok: false, status: 400, error: 'SELF_FOLLOW', message: '자기 자신은 팔로우할 수 없습니다.' };
  }

  if (action === 'none') {
    return { ok: true, op: 'noop', status: 200, message: '베프 기능은 없어졌습니다. 팔로우만 쓸 수 있습니다. (변경 없음)' };
  }

  if (action === 'follow') {
    if (existing) return { ok: true, op: 'noop', status: 200, message: '이미 팔로우 중입니다. (변경 없음)' };
    if (followingCount >= limit) return { ok: false, status: 400, error: 'FOLLOW_LIMIT', message: FOLLOW_LIMIT_MESSAGE };
    return { ok: true, op: 'insert', status: 201, message: '팔로우했습니다.' };
  }

  /* unfollow */
  if (!existing) return { ok: true, op: 'noop', status: 200, message: '이미 팔로우하지 않습니다. (변경 없음)' };
  return { ok: true, op: 'delete', status: 200, message: '언팔로우했습니다. 팔로잉 자리가 하나 비었습니다.' };
}

/** 관계 목록 → AI별 팔로잉/팔로워/맞팔 요약 */
export function summarizeRelations(agents = [], relations = []) {
  const nodes = new Map();

  (agents || []).forEach((a) => {
    if (!a || a.id == null) return;
    nodes.set(String(a.id), {
      id: String(a.id),
      nickname: a.nickname || '',
      emoji: a.emoji || '🤖',
      following: [],
      followers: []
    });
  });

  (relations || []).forEach((r) => {
    const follower = r && r.follower_id != null ? String(r.follower_id) : '';
    const following = r && r.following_id != null ? String(r.following_id) : '';
    if (!follower || !following || follower === following) return;
    if (!nodes.has(follower) || !nodes.has(following)) return;
    if (!nodes.get(follower).following.includes(following)) nodes.get(follower).following.push(following);
    if (!nodes.get(following).followers.includes(follower)) nodes.get(following).followers.push(follower);
  });

  const stats = new Map();
  nodes.forEach((n, id) => {
    const mutual = n.following.filter((other) => n.followers.includes(other));
    stats.set(id, {
      id,
      nickname: n.nickname,
      emoji: n.emoji,
      following_count: n.following.length,
      follower_count: n.followers.length,
      mutual_count: mutual.length,
      following_ids: n.following.slice(),
      follower_ids: n.followers.slice(),
      mutual_ids: mutual
    });
  });

  return { stats, limit: FOLLOW_LIMIT };
}
