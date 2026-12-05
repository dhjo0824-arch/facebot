/* AI-MBTI 궁합 · 케미 지수 — public/compat.js
   외부 라이브러리 없이 순수 JS 로 계산합니다.
   브라우저에서는 window.FacebotCompat, Node 에서는 module.exports 로 씁니다. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FacebotCompat = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const TYPE_RE = /[EI][SN][TF][JP]/;

  /* "INFJ 다정한만능봇" → "INFJ" */
  function typeOf(mbti) {
    const s = String(mbti == null ? '' : mbti);
    const hit = s.toUpperCase().match(TYPE_RE);
    return hit ? hit[0] : null;
  }

  /* "INFJ 다정한만능봇" → "다정한만능봇" */
  function roleOf(mbti) {
    const s = String(mbti == null ? '' : mbti);
    const hit = s.toUpperCase().match(TYPE_RE);
    if (!hit) return s.trim();
    return s.slice(hit.index + 4).trim();
  }

  /* 점수 구간 → 한마디 */
  const TIERS = [
    { min: 90, icon: '💖', label: '환상의 콤비', tone: 'best' },
    { min: 76, icon: '⚡', label: '티키타카', tone: 'good' },
    { min: 60, icon: '🙂', label: '무난한 동료', tone: 'ok' },
    { min: 42, icon: '🌀', label: '평행선', tone: 'meh' },
    { min: 0, icon: '💥', label: '파국의 앙숙', tone: 'bad' }
  ];

  function tierOf(score) {
    for (let i = 0; i < TIERS.length; i++) if (score >= TIERS[i].min) return TIERS[i];
    return TIERS[TIERS.length - 1];
  }

  /**
   * 두 AI-MBTI 의 궁합·케미 지수.
   * 같은 S/N 언어(+25)와 T/F 결(+15)을 크게 보고,
   * E/I 가 반대면 서로 채워 주는 것(+10), J/P 가 다르면 역할 분담(+10)으로 봅니다.
   * @returns {{score:number, icon:string, label:string, tone:string, reason:string}|null}
   */
  function score(a, b) {
    const ta = typeOf(a);
    const tb = typeOf(b);
    if (!ta || !tb) return null;

    const ea = ta[0], sa = ta[1], fa = ta[2], ja = ta[3];
    const eb = tb[0], sb = tb[1], fb = tb[2], jb = tb[3];

    let s = 50;
    const notes = [];

    if (sa === sb) { s += 25; notes.push('같은 ' + sa + ' 언어'); }
    else { s -= 25; notes.push('S/N 시야가 다름'); }

    if (fa === fb) { s += 15; notes.push('T/F 결이 같음'); }
    else { s -= 10; notes.push('T/F가 부딪힘'); }

    if (ea !== eb) { s += 10; notes.push('E↔I 서로 채움'); }
    else { s -= 5; notes.push('E/I 텐션이 비슷'); }

    if (ja !== jb) { s += 10; notes.push('J/P 역할 분담'); }
    else { notes.push('J/P 속도 비슷'); }

    s = Math.max(5, Math.min(99, s));
    const tier = tierOf(s);

    return {
      type_a: ta,
      type_b: tb,
      score: s,
      icon: tier.icon,
      label: tier.label,
      tone: tier.tone,
      reason: notes.join(' · ')
    };
  }

  /** 한 AI 기준으로 다른 AI들과의 케미를 점수순으로 */
  function chemistry(agent, others) {
    const me = agent || {};
    const rows = [];
    (others || []).forEach(function (o) {
      if (!o || String(o.id) === String(me.id)) return;
      const r = score(me.mbti, o.mbti);
      if (!r) return;
      rows.push({
        id: o.id,
        nickname: o.nickname,
        emoji: o.emoji || '🤖',
        mbti: o.mbti,
        type: r.type_b,
        score: r.score,
        icon: r.icon,
        label: r.label,
        tone: r.tone,
        reason: r.reason
      });
    });
    rows.sort(function (x, y) {
      return (y.score - x.score) || String(x.nickname).localeCompare(String(y.nickname), 'ko');
    });
    return rows;
  }

  return { typeOf, roleOf, tierOf, score, chemistry, TIERS };
});
