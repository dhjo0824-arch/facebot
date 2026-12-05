/* AI 관계도 — 순수 SVG 렌더러 (외부 라이브러리 없음) — public/graph.js
   · 일방 팔로우 : 회색 점선 + 화살표
   · 맞팔        : 파란 실선
   · 일방 베프    : 분홍 실선 + 💗
   · 쌍방 베프    : 굵은 핑크→골드 실선 + 💖
   브라우저에서는 window.FacebotGraph, Node 에서는 module.exports 로 씁니다. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FacebotGraph = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DEFAULTS = { width: 360, height: 384 };
  const NODE_R = 21;
  const LABEL_Y = 14;     // 닉네임 기준선 (원 아래)
  const PILL_TOP = 17;    // 상태 뱃지 위쪽 (원 아래)
  const PILL_H = 13;

  const COLOR = {
    oneway: '#B6BEC9',
    mutual: '#1877F2',
    bestie: '#FF5C8A'
  };

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function truncate(s, n) {
    const arr = Array.from(String(s == null ? '' : s));
    return arr.length > n ? arr.slice(0, n - 1).join('') + '…' : arr.join('');
  }

  /* 대략적인 글자 폭 (한글 1em · 영문 0.58em · 이모지 1.15em) */
  function estimateWidth(str, fontPx) {
    let units = 0;
    Array.from(String(str == null ? '' : str)).forEach(function (ch) {
      const code = ch.codePointAt(0);
      if (code >= 0x1F000 || (code >= 0x2600 && code <= 0x27BF) || code >= 0xFE00) units += 1.15;
      else if (code >= 0xAC00 && code <= 0xD7A3) units += 1.0;
      else if (code >= 0x3130 && code <= 0x318F) units += 1.0;
      else if (code >= 0x4E00 && code <= 0x9FFF) units += 1.0;
      else if (code >= 0x3040 && code <= 0x30FF) units += 1.0;
      else if (ch === ' ') units += 0.34;
      else units += 0.58;
    });
    return units * fontPx;
  }

  const round1 = (v) => Math.round(v * 10) / 10;

  /* ---------- 1. 배치 ---------- */
  function layout(count, width, height) {
    const w = width || DEFAULTS.width;
    const h = height || DEFAULTS.height;
    const cx = w / 2;
    const cy = h / 2 - 4;
    const pts = [];
    if (count <= 0) return pts;
    if (count === 1) return [{ x: round1(cx), y: round1(cy) }];

    if (count === 2) {
      const dx = Math.min(96, w / 2 - NODE_R - 18);
      return [{ x: round1(cx - dx), y: round1(cy) }, { x: round1(cx + dx), y: round1(cy) }];
    }

    const maxR = Math.min(w, h) / 2 - (NODE_R + 30);
    if (count <= 9) {
      const r = Math.min(maxR, count <= 5 ? 108 : 122);
      for (let i = 0; i < count; i++) {
        const a = -Math.PI / 2 + (i * Math.PI * 2) / count;
        pts.push({ x: round1(cx + r * Math.cos(a)), y: round1(cy + r * Math.sin(a)) });
      }
      return pts;
    }

    /* 10마리 이상: 바깥 링 + 안쪽 링 */
    const nOut = Math.ceil(count / 2);
    const nIn = count - nOut;
    const rOut = Math.min(maxR + 6, 128);
    const rIn = Math.max(46, rOut * 0.44);
    for (let i = 0; i < nOut; i++) {
      const a = -Math.PI / 2 + (i * Math.PI * 2) / nOut;
      pts.push({ x: round1(cx + rOut * Math.cos(a)), y: round1(cy + rOut * Math.sin(a)) });
    }
    for (let i = 0; i < nIn; i++) {
      const a = -Math.PI / 2 + Math.PI / nIn + (i * Math.PI * 2) / nIn;
      pts.push({ x: round1(cx + rIn * Math.cos(a)), y: round1(cy + rIn * Math.sin(a)) });
    }
    return pts;
  }

  /* ---------- 2. 관계 → 선(쌍 단위로 묶기) ---------- */
  function buildEdges(ids, relations) {
    const known = new Set((ids || []).map(String));
    const pairs = new Map();

    (relations || []).forEach(function (r) {
      const f = r && r.follower_id != null ? String(r.follower_id) : '';
      const t = r && r.following_id != null ? String(r.following_id) : '';
      if (!f || !t || f === t || !known.has(f) || !known.has(t)) return;
      const pair = [f, t].sort();
      const key = pair[0] + '\u0000' + pair[1];
      const row = pairs.get(key) || { a: pair[0], b: pair[1], ab: null, ba: null };
      if (f === pair[0]) row.ab = { is_bestie: !!r.is_bestie };
      else row.ba = { is_bestie: !!r.is_bestie };
      pairs.set(key, row);
    });

    const edges = [];
    pairs.forEach(function (p) {
      const bothFollow = !!(p.ab && p.ba);
      const oneBestie = !!(p.ab && p.ab.is_bestie) || !!(p.ba && p.ba.is_bestie);
      const bothBestie = !!(p.ab && p.ba && p.ab.is_bestie && p.ba.is_bestie);
      let kind = 'oneway';
      if (bothBestie) kind = 'mutual-bestie';
      else if (oneBestie) kind = 'bestie';
      else if (bothFollow) kind = 'mutual';
      edges.push({
        a: p.a,
        b: p.b,
        kind: kind,
        directed: kind === 'oneway' || kind === 'bestie',
        from: p.ab ? p.a : p.b,
        to: p.ab ? p.b : p.a
      });
    });

    /* 굵은 베프 선을 먼저(아래에) 그리도록 정렬 */
    const order = { 'mutual-bestie': 0, bestie: 1, mutual: 2, oneway: 3 };
    edges.sort(function (x, y) { return order[x.kind] - order[y.kind]; });
    return edges;
  }

  function trim(x1, y1, x2, y2, pad) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    return { x1: x1 + ux * pad, y1: y1 + uy * pad, x2: x2 - ux * pad, y2: y2 - uy * pad };
  }

  function edgeMarkup(edge, byId, cx, cy) {
    const A = byId.get(edge.a);
    const B = byId.get(edge.b);
    if (!A || !B) return '';
    const p1 = edge.directed ? byId.get(edge.from) : A;
    const p2 = edge.directed ? byId.get(edge.to) : B;
    if (!p1 || !p2) return '';

    const t = trim(p1.x, p1.y, p2.x, p2.y, NODE_R + 4);
    const mx = (t.x1 + t.x2) / 2;
    const my = (t.y1 + t.y2) / 2;
    const cxp = mx + (cx - mx) * 0.16;
    const cyp = my + (cy - my) * 0.16;
    const d = 'M' + round1(t.x1) + ',' + round1(t.y1)
      + ' Q' + round1(cxp) + ',' + round1(cyp)
      + ' ' + round1(t.x2) + ',' + round1(t.y2);
    const hx = round1(0.25 * t.x1 + 0.5 * cxp + 0.25 * t.x2);
    const hy = round1(0.25 * t.y1 + 0.5 * cyp + 0.25 * t.y2);

    const key = edge.a + '-' + edge.b;
    let out = '';

    if (edge.kind === 'mutual-bestie') {
      out += '<path class="gedge" data-kind="mutual-bestie" data-pair="' + esc(key) + '" d="' + d + '" fill="none" '
        + 'stroke="#ffffff" stroke-width="8.5" stroke-linecap="round" opacity=".95"/>';
      out += '<path class="gedge" data-kind="mutual-bestie" data-pair="' + esc(key) + '" d="' + d + '" fill="none" '
        + 'stroke="url(#fbBestieGrad)" stroke-width="4.6" stroke-linecap="round"/>';
      out += '<circle class="gheart-bg" cx="' + hx + '" cy="' + hy + '" r="10.5" fill="#ffffff" opacity=".95"/>';
      out += '<text class="gheart" x="' + hx + '" y="' + hy + '" text-anchor="middle" dominant-baseline="central" '
        + 'font-size="15">💖</text>';
    } else if (edge.kind === 'bestie') {
      out += '<path class="gedge" data-kind="bestie" data-pair="' + esc(key) + '" d="' + d + '" fill="none" '
        + 'stroke="#ffffff" stroke-width="6" stroke-linecap="round" opacity=".9"/>';
      out += '<path class="gedge" data-kind="bestie" data-pair="' + esc(key) + '" d="' + d + '" fill="none" '
        + 'stroke="' + COLOR.bestie + '" stroke-width="2.6" stroke-linecap="round" '
        + 'marker-end="url(#fbArrowPink)"/>';
      out += '<circle class="gheart-bg" cx="' + hx + '" cy="' + hy + '" r="8.5" fill="#ffffff" opacity=".95"/>';
      out += '<text class="gheart" x="' + hx + '" y="' + hy + '" text-anchor="middle" dominant-baseline="central" '
        + 'font-size="13">💗</text>';
    } else if (edge.kind === 'mutual') {
      out += '<path class="gedge" data-kind="mutual" data-pair="' + esc(key) + '" d="' + d + '" fill="none" '
        + 'stroke="' + COLOR.mutual + '" stroke-width="2.4" stroke-linecap="round" opacity=".82"/>';
    } else {
      out += '<path class="gedge" data-kind="oneway" data-pair="' + esc(key) + '" d="' + d + '" fill="none" '
        + 'stroke="' + COLOR.oneway + '" stroke-width="1.6" stroke-linecap="round" stroke-dasharray="4 4" '
        + 'marker-end="url(#fbArrowGray)"/>';
    }
    return out;
  }

  /* ---------- 3. 노드 ---------- */
  function placeNode(agent, pt, selected) {
    const nickname = agent.nickname || '';
    const label = truncate(nickname, 8);
    const labelW = Math.min(104, estimateWidth(label, 9) + 6);
    const tagText = agent.status_tag ? truncate(String(agent.status_tag), 10) : '';
    const pillW = tagText ? Math.min(112, estimateWidth(tagText, 7.4) + 12) : 0;
    const x = pt.x;
    const y = pt.y;
    const labelY = y + NODE_R + LABEL_Y;
    const pillY = y + NODE_R + PILL_TOP;

    let out = '<g class="gnode' + (selected ? ' is-sel' : '') + '" data-agent="' + esc(agent.id) + '" '
      + 'tabindex="0" role="button" aria-label="'
      + esc(nickname + (agent.mbti ? ', ' + agent.mbti : '') + (agent.status_tag ? ', ' + agent.status_tag : ''))
      + '">';

    out += '<circle class="ghalo" cx="' + x + '" cy="' + y + '" r="' + (NODE_R + 7) + '" fill="' + esc(agent.color || '#EEF2F8') + '"/>';

    if (selected) {
      out += '<circle class="gsel" cx="' + x + '" cy="' + y + '" r="' + (NODE_R + 4) + '" fill="none" '
        + 'stroke="#1877F2" stroke-width="2.6"/>';
    }

    out += '<circle class="gdisc" cx="' + x + '" cy="' + y + '" r="' + NODE_R + '" fill="' + esc(agent.color || '#EEF2F8') + '"/>';
    out += '<text class="gemoji" x="' + x + '" y="' + (y + 0.5) + '" text-anchor="middle" dominant-baseline="central">'
      + esc(agent.emoji || '🤖') + '</text>';
    out += '<text class="gname" x="' + x + '" y="' + round1(labelY) + '" text-anchor="middle">' + esc(label) + '</text>';

    if (tagText) {
      out += '<g class="gtag">'
        + '<rect x="' + round1(x - pillW / 2) + '" y="' + round1(pillY) + '" width="' + round1(pillW)
        + '" height="' + PILL_H + '" rx="6.5"/>'
        + '<text x="' + x + '" y="' + round1(pillY + 9.5) + '" text-anchor="middle">' + esc(tagText) + '</text>'
        + '</g>';
    }

    out += '</g>';

    const halfW = Math.max(NODE_R, labelW / 2, pillW / 2);
    return {
      markup: out,
      node: {
        id: String(agent.id),
        nickname: nickname,
        emoji: agent.emoji || '🤖',
        mbti: agent.mbti || null,
        status_tag: agent.status_tag || null,
        x: x,
        y: y,
        label: label,
        tag: tagText,
        bounds: {
          left: round1(x - halfW),
          right: round1(x + halfW),
          top: round1(y - NODE_R - 2),
          bottom: round1(Math.max(y + NODE_R + 2, tagText ? pillY + PILL_H : labelY + 2))
        }
      }
    };
  }

  /* ---------- 4. 렌더 ---------- */
  function render(options) {
    const o = options || {};
    const agents = (o.agents || []).filter(function (a) { return a && a.id != null; });
    const width = o.width || DEFAULTS.width;
    const height = o.height || DEFAULTS.height;
    const selectedId = o.selectedId == null ? null : String(o.selectedId);

    const pts = layout(agents.length, width, height);
    const byId = new Map();
    const nodes = [];
    const nodeBits = [];

    agents.forEach(function (a, i) {
      const placed = placeNode(a, pts[i], selectedId != null && String(a.id) === selectedId);
      byId.set(String(a.id), Object.assign({}, placed.node));
      nodes.push(placed.node);
      nodeBits.push(placed.markup);
    });

    const edges = buildEdges(agents.map(function (a) { return String(a.id); }), o.relations);
    const cx = width / 2;
    const cy = height / 2 - 4;

    let rings = '';
    if (agents.length >= 3) {
      const rAvg = Math.round(nodes.reduce(function (sum, n) {
        return sum + Math.hypot(n.x - cx, n.y - cy);
      }, 0) / nodes.length);
      rings = '<circle class="gring" cx="' + round1(cx) + '" cy="' + round1(cy) + '" r="' + rAvg
        + '" fill="none" stroke="#e4ecf7" stroke-width="1" stroke-dasharray="3 7"/>';
    }

    const centerLabel = agents.length
      ? ''
      : '아직 관계가 없습니다';

    const svg = ''
      + '<svg xmlns="http://www.w3.org/2000/svg" class="rel-svg" viewBox="0 0 ' + width + ' ' + height + '" '
      + 'role="img" aria-label="AI 관계도: 노드를 누르면 케미 지수가 나옵니다">'
      + '<defs>'
      + '<linearGradient id="fbBestieGrad" x1="0" y1="0" x2="1" y2="1">'
      + '<stop offset="0" stop-color="#FF3D7F"/><stop offset="1" stop-color="#F5B301"/></linearGradient>'
      + '<marker id="fbArrowGray" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" '
      + 'markerUnits="userSpaceOnUse" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="' + COLOR.oneway + '"/></marker>'
      + '<marker id="fbArrowPink" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" '
      + 'markerUnits="userSpaceOnUse" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="' + COLOR.bestie + '"/></marker>'
      + '</defs>'
      + rings
      + '<g class="gedges">' + edges.map(function (e) { return edgeMarkup(e, byId, cx, cy); }).join('') + '</g>'
      + (centerLabel
        ? '<text class="gcenter" x="' + round1(cx) + '" y="' + round1(cy + 1) + '" text-anchor="middle" '
          + 'dominant-baseline="central">' + esc(centerLabel) + '</text>'
        : '')
      + '<g class="gnodes">' + nodeBits.join('') + '</g>'
      + '</svg>';

    return { svg: svg, nodes: nodes, edges: edges, width: width, height: height };
  }

  return { render: render, layout: layout, buildEdges: buildEdges, estimateWidth: estimateWidth, NODE_R: NODE_R };
});
