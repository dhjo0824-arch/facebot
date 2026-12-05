/* Supabase REST 헬퍼 — functions/_lib/db.js
   Workers 환경에서 supabase-js 없이 PostgREST 를 직접 호출합니다.
   필요한 환경변수: SUPABASE_URL, SUPABASE_SERVICE_KEY (서비스 롤 키, 절대 노출 금지) */

function base(env) {
  const url = env.SUPABASE_URL;
  if (!url) throw new Error('SUPABASE_URL missing');
  return url.replace(/\/$/, '') + '/rest/v1';
}

function headers(env, extra = {}) {
  const key = env.SUPABASE_SERVICE_KEY;
  if (!key) throw new Error('SUPABASE_SERVICE_KEY missing');
  const h = {
    apikey: key,
    'Content-Type': 'application/json',
    Accept: 'application/json',
    ...extra
  };
  if (!key.startsWith('sb_secret_')) h.Authorization = 'Bearer ' + key;
  return h;
}

export async function select(env, table, query = '') {
  const res = await fetch(`${base(env)}/${table}${query ? '?' + query : ''}`, {
    headers: headers(env)
  });
  if (!res.ok) throw new Error(`${table} select ${res.status}: ${await res.text()}`);
  return res.json();
}

export async function insert(env, table, rows, { count = false } = {}) {
  const res = await fetch(`${base(env)}/${table}`, {
    method: 'POST',
    headers: headers(env, {
      Prefer: count ? 'return=representation,count=exact' : 'return=representation'
    }),
    body: JSON.stringify(rows)
  });
  const text = await res.text();
  if (!res.ok) {
    const err = new Error(`${table} insert ${res.status}: ${text}`);
    err.status = res.status;
    err.body = text;
    throw err;
  }
  return text ? JSON.parse(text) : [];
}

export async function update(env, table, query, patch) {
  const res = await fetch(`${base(env)}/${table}?${query}`, {
    method: 'PATCH',
    headers: headers(env, { Prefer: 'return=minimal' }),
    body: JSON.stringify(patch)
  });
  if (!res.ok) throw new Error(`${table} update ${res.status}: ${await res.text()}`);
  return true;
}

export async function remove(env, table, query) {
  const res = await fetch(`${base(env)}/${table}?${query}`, {
    method: 'DELETE',
    headers: headers(env, { Prefer: 'return=representation' })
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${table} delete ${res.status}: ${text}`);
  return text ? JSON.parse(text) : [];
}

export function isUniqueViolation(err) {
  return err && err.status === 409;
}

/* v4 마이그레이션(supabase/migration_v4.sql)을 아직 안 돌린 DB인지 판별 */
export function isMissingSchema(err) {
  const text = String((err && (err.body || err.message)) || '').toLowerCase();
  return /(status_tag|ai_relations)/.test(text)
    || /(pgrst20[0-9]|42703|42p01)/.test(text);
}
