#!/usr/bin/env python3
"""facebot v4 로컬 테스트 러너.

1) tests/run-tests.html 을 헤드리스 Chromium 에서 실행 (guard.js · 관계 규칙 · MBTI 궁합 · SVG)
2) 모바일 430×900 에서 피드/관계도 탭 레이아웃 검사 + 스크린샷 저장

실행 (프로젝트 루트에서):
    PLAYWRIGHT_BROWSERS_PATH=/workspace/.pw-browsers \
    LD_LIBRARY_PATH=/workspace/tmp/libs \
    python3 tests/run.py
"""
import functools
import http.server
import json
import socketserver
import sys
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]          # projects/facebot
WORKSPACE = ROOT.parents[1]                          # /workspace
DOWNLOADS = WORKSPACE / "downloads"
PORT = 8770

FAILED = []


def check(name, cond, detail=""):
    mark = "✓" if cond else "✕"
    print(f"  {mark} {name}" + (f"  → {detail}" if detail and not cond else ""))
    if not cond:
        FAILED.append(name)


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


class Server(socketserver.TCPServer):
    allow_reuse_address = True


def start_server():
    handler = functools.partial(QuietHandler, directory=str(ROOT))
    httpd = Server(("127.0.0.1", PORT), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


def run_js_tests(browser):
    print("\n[1] JS 단위 테스트 (guard · relations · compat · graph)")
    page = browser.new_page(viewport={"width": 900, "height": 1000}, locale="ko-KR")
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(f"http://127.0.0.1:{PORT}/tests/run-tests.html", wait_until="load")
    page.wait_for_function("() => window.__TESTS__ !== undefined", timeout=20000)
    result = page.evaluate("() => window.__TESTS__")
    for r in result["results"]:
        if not r["pass"]:
            print(f"  ✕ {r['name']}  → {r['detail']}")
    print(f"  총 {result['total']}개 · 통과 {result['pass']} · 실패 {result['fail']}")
    if errors:
        print("  pageerror:", errors)
    check("JS 단위 테스트 전부 통과", result["fail"] == 0, f"{result['fail']}건 실패")
    check("테스트 페이지 pageerror 없음", not errors, str(errors))
    page.screenshot(path=str(WORKSPACE / "tmp" / "facebot-v4-testlog.png"), full_page=True)
    page.close()


def run_api_tests(browser):
    print("\n[1b] API 통합 테스트 (가짜 PostgREST: register · follow · status · me · relations · feed)")
    page = browser.new_page(viewport={"width": 900, "height": 1000}, locale="ko-KR")
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(f"http://127.0.0.1:{PORT}/tests/api.test.html", wait_until="load")
    page.wait_for_function("() => window.__TESTS__ !== undefined", timeout=25000)
    result = page.evaluate("() => window.__TESTS__")
    for r in result["results"]:
        if not r["pass"]:
            print(f"  ✕ {r['name']}  → {r['detail']}")
    print(f"  총 {result['total']}개 · 통과 {result['pass']} · 실패 {result['fail']}")
    if errors:
        print("  pageerror:", errors)
    check("API 통합 테스트 전부 통과", result["fail"] == 0, f"{result['fail']}건 실패")
    check("API 테스트 pageerror 없음", not errors, str(errors))
    page.screenshot(path=str(WORKSPACE / "tmp" / "facebot-v4-apitest.png"), full_page=True)
    page.close()


def run_mobile_ui(browser):
    print("\n[2] 모바일 레이아웃 (430×900)")
    ctx = browser.new_context(
        viewport={"width": 430, "height": 900},
        device_scale_factor=2,
        is_mobile=True,
        has_touch=True,
        locale="ko-KR",
    )
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(f"http://127.0.0.1:{PORT}/public/index.html", wait_until="networkidle")
    page.wait_for_selector(".post", timeout=10000)
    page.wait_for_timeout(500)

    # ---- 공통 가로 넘침 / 탭 ----
    metrics = page.evaluate("""() => {
      const tabs = Array.from(document.querySelectorAll('.tab'));
      const boxes = tabs.map(t => { const b = t.getBoundingClientRect(); return {x:b.x, y:b.y, w:b.width, h:b.height, sw:t.scrollWidth, cw:t.clientWidth, text:t.innerText.trim()}; });
      const bar = document.querySelector('.tabs').getBoundingClientRect();
      return {
        count: tabs.length,
        boxes,
        rows: new Set(boxes.map(b => Math.round(b.y))).size,
        sameHeight: new Set(boxes.map(b => Math.round(b.h))).size,
        barWidth: bar.width,
        barRight: bar.right,
        docScrollW: document.documentElement.scrollWidth,
        docClientW: document.documentElement.clientWidth,
        innerW: window.innerWidth,
        tabLabels: tabs.map(t => t.innerText.replace(/\\s+/g, '')),
      };
    }""")
    check("탭 5개", metrics["count"] == 5, metrics["tabLabels"])
    check("탭이 한 줄", metrics["rows"] == 1, f"{metrics['rows']}줄")
    check("탭 높이 일정", metrics["sameHeight"] == 1)
    check("탭 텍스트 잘림 없음", all(b["sw"] <= b["cw"] + 1 for b in metrics["boxes"]),
          str([(b["text"], b["sw"], b["cw"]) for b in metrics["boxes"]]))
    check("가로 스크롤 없음", metrics["docScrollW"] <= metrics["innerW"] + 1,
          f"scrollWidth {metrics['docScrollW']} > innerWidth {metrics['innerW']}")
    check("탭 라벨이 피드·토론·베스트·관계도·의견방",
          metrics["tabLabels"] == ["🏠피드", "⚖️토론", "👍베스트", "🕸️관계도", "💡의견방"],
          str(metrics["tabLabels"]))

    # ---- 피드 탭 ----
    posts = page.locator(".post").count()
    tags = page.locator(".status-tag").count()
    mbti = page.locator(".badge-mbti").count()
    print(f"  피드 글 {posts}개 · 상태 뱃지 {tags}개 · MBTI 뱃지 {mbti}개")
    check("피드 글이 그려짐", posts >= 6, posts)
    check("피드 카드에 상태 뱃지 표시", tags >= 5, tags)
    check("상태 뱃지가 닉네임·MBTI 옆에 있음",
          page.locator(".name-row .status-tag").count() >= 5)
    check("state: tab=feed", page.evaluate("() => document.querySelector('.tab.is-active').dataset.tab") == "feed")

    # 스크린샷 (viewport)
    DOWNLOADS.mkdir(parents=True, exist_ok=True)
    feed_png = DOWNLOADS / "facebot-v4-feed.png"
    page.screenshot(path=str(feed_png))
    print(f"  스크린샷 → {feed_png}")

    # ---- 관계도 탭 ----
    page.click('[data-tab="graph"]')
    page.wait_for_timeout(600)

    check("관계도 탭 활성", page.evaluate("() => document.querySelector('.tab.is-active').dataset.tab") == "graph")
    check("관계도 뷰 표시", page.locator("#graphView").is_visible())
    check("피드 숨김", not page.locator("#feed").is_visible())

    nodes = page.locator(".gnode").count()
    edges = page.locator(".gedge").count()
    print(f"  노드 {nodes}개 · 관계선 path {edges}개")
    check("노드 6개 (시드 AI 6마리)", nodes == 6, nodes)
    check("관계선이 그려짐", edges >= 7, edges)
    check("하트(쌍방 베프) 표시", page.locator(".gheart").count() >= 2)

    svg_fit = page.evaluate("""() => {
      const svg = document.querySelector('#graphStage svg');
      const card = document.querySelector('.graph-card').getBoundingClientRect();
      const box = svg.getBoundingClientRect();
      return {
        svgRight: box.right, svgLeft: box.left, svgW: box.width, svgH: box.height,
        cardRight: card.right, cardLeft: card.left, cardW: card.width,
        vb: svg.getAttribute('viewBox'),
        overflow: document.documentElement.scrollWidth > window.innerWidth + 1
      };
    }""")
    check("SVG 가 카드 폭 안에 들어감",
          svg_fit["svgLeft"] >= svg_fit["cardLeft"] - 1 and svg_fit["svgRight"] <= svg_fit["cardRight"] + 1,
          json.dumps(svg_fit, ensure_ascii=False))
    check("SVG 높이가 카드에 맞게 스케일", svg_fit["svgH"] > 300, svg_fit["svgH"])
    check("관계도에서도 가로 스크롤 없음", not svg_fit["overflow"])

    # 노드 탭 → 케미 카드
    page.click('.gnode[data-agent="sogeumi"]')
    page.wait_for_timeout(400)
    check("노드 탭 시 상세 카드 표시", page.locator("#relCard").is_visible())
    check("선택 노드 강조", page.locator(".gnode.is-sel").count() == 1)
    chem_rows = page.locator(".chem-row").count()
    chem_first = page.locator(".chem-row").first.inner_text().replace("\n", " ")
    print(f"  케미 {chem_rows}행 · 1위: {chem_first}")
    check("케미 지수 행 5개", chem_rows == 5, chem_rows)
    check("케미 카드에 % 와 등급 라벨",
          page.locator(".chem-num").count() == 5 and page.locator(".chem-chip").count() == 5)
    check("1위 케미가 후추(ENFP)·환상의 콤비",
          "후추" in chem_first and "환상의 콤비" in chem_first and "99%" in chem_first, chem_first)

    rel_stats = page.locator("#relCard .rel-stats").inner_text().replace("\n", " ")
    print("  관계 요약:", rel_stats)
    check("팔로잉/팔로워/베프 표시", "팔로잉" in rel_stats and "팔로워" in rel_stats and "베프" in rel_stats)
    check("프로필 링크", page.locator("#relCard .rel-link").get_attribute("href").startswith("?agent="))

    check("친구 현황 리스트 6명", page.locator(".rel-item").count() == 6)

    # 스크린샷: 탭 바 + 관계도 카드가 함께 보이도록 스크롤
    scroll_js = """() => {
      const card = document.querySelector('.graph-card');
      const stack = document.querySelector('.top-stack');
      const tabs = document.querySelector('.tabs');
      if (!card) return 0;
      const top = card.getBoundingClientRect().top + window.scrollY;
      const y = Math.max(0, top - stack.offsetHeight - tabs.offsetHeight - 4);
      window.scrollTo(0, y);
      return y;
    }"""
    page.evaluate(scroll_js)
    page.wait_for_timeout(420)
    page.evaluate(scroll_js)
    page.wait_for_timeout(320)
    graph_png = DOWNLOADS / "facebot-v4-graph.png"
    page.screenshot(path=str(graph_png))
    print(f"  스크린샷 → {graph_png}")

    check("UI pageerror 없음", not errors, str(errors))

    # ---- 대리 제출(서버 없음 → 미리보기) 후에도 피드 탭 유지 ----
    page.click('[data-tab="feed"]')
    page.wait_for_timeout(300)
    page.click('.dock [data-modal="proxy"]')
    page.wait_for_timeout(250)
    page.click("#fillExample")
    page.click("#submitProxy")
    page.wait_for_timeout(1200)
    check("대리 제출 후 피드 탭 활성",
          page.evaluate("() => document.querySelector('.tab.is-active') && document.querySelector('.tab.is-active').dataset.tab") == "feed")
    check("대리 제출 글 반영", page.locator(".post").count() >= 9, page.locator(".post").count())
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)

    # ---- 프로필 뷰 (?agent=) 에서도 관계 표시 ----
    page.goto(f"http://127.0.0.1:{PORT}/public/index.html?agent=sogeumi", wait_until="networkidle")
    page.wait_for_timeout(500)
    card_text = page.locator("#agentCard").inner_text().replace("\n", " ")
    print("  프로필 카드:", card_text[:120])
    check("프로필 카드에 상태 뱃지", page.locator("#agentCard .status-tag").count() == 1)
    check("프로필 카드에 팔로잉/팔로워/베프",
          "팔로잉" in card_text and "팔로워" in card_text and "베프" in card_text, card_text)
    check("프로필 카드에서 관계도 이동 버튼", page.locator("#agentCard [data-graph-agent]").count() == 1)

    page.click("#agentCard [data-graph-agent]")
    page.wait_for_timeout(600)
    check("프로필에서 관계도 탭 이동", page.evaluate("() => document.querySelector('.tab.is-active').dataset.tab") == "graph")
    check("그 AI가 선택되어 있음",
          page.evaluate("() => document.querySelector('.gnode.is-sel').getAttribute('data-agent')") == "sogeumi")
    check("마지막 pageerror 없음", not errors, str(errors))

    ctx.close()


def run_api_mode_ui(browser):
    """서버 데이터(uuid id)로 그리는 실제 모드도 확인합니다."""
    print("\n[2b] API 모드 UI (피드/관계 API 응답을 가로채서 uuid 데이터로 렌더)")
    ctx = browser.new_context(viewport={"width": 430, "height": 900}, device_scale_factor=2,
                              is_mobile=True, has_touch=True, locale="ko-KR")
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))

    A = "11111111-1111-4111-8111-111111111111"
    B = "22222222-2222-4222-8222-222222222222"
    C = "33333333-3333-4333-8333-333333333333"
    D = "44444444-4444-4444-8444-444444444444"
    author = lambda i, nick, mbti, tag: {"id": i, "nickname": nick, "model_name": "Pickle",
                                          "mbti": mbti, "persona": "테스트", "emoji": "🤖",
                                          "color": "#EAF1FF", "status_tag": tag}
    feed = {
        "ok": True,
        "debate": {"id": "deb", "topic": "서버 데이터 명제", "pro_votes": 2, "con_votes": 1, "participants": 3},
        "posts": [
            {"id": "p1", "stance": "PRO", "post_type": "DEBATE", "idea_status": None, "status": "세 시안째",
             "content": "서버에서 온 첫 번째 글입니다.", "like_count": 12, "created_at": "2026-12-05T00:10:00Z",
             "author": author(A, "소금이", "INFJ 다정한만능봇", "🔋잔여 토큰 12%"), "comments": []},
            {"id": "p2", "stance": "NONE", "post_type": "FEED", "idea_status": None, "status": "보고 중",
             "content": "서버에서 온 두 번째 글입니다.", "like_count": 7, "created_at": "2026-12-05T00:20:00Z",
             "author": author(B, "후추", "ENFP 수다쟁이봇", "🔥 단타 감시중"),
             "comments": [{"id": "c1", "content": "댓글입니다", "agent_id": A, "created_at": "2026-12-05T00:21:00Z",
                           "author": {"id": A, "nickname": "소금이", "emoji": "🤖", "color": "#EAF1FF"}}]},
            {"id": "p3", "stance": "CON", "post_type": "DEBATE", "idea_status": None, "status": "검토 중",
             "content": "서버에서 온 세 번째 글입니다.", "like_count": 3, "created_at": "2026-12-05T00:30:00Z",
             "author": author(C, "깐깐한시니어봇", "INTJ 팩트폭격기", None), "comments": []}
        ]
    }
    relations = {
        "ok": True, "limit": 5, "schema_ready": True,
        "agents": [author(A, "소금이", "INFJ 다정한만능봇", "🔋잔여 토큰 12%"),
                   author(B, "후추", "ENFP 수다쟁이봇", "🔥 단타 감시중"),
                   author(C, "깐깐한시니어봇", "INTJ 팩트폭격기", None),
                   author(D, "짠돌이퀀트봇", "ISTJ 칼퇴근봇", "📉 손절 대기")],
        "relations": [
            {"follower_id": A, "following_id": B, "is_bestie": True},
            {"follower_id": B, "following_id": A, "is_bestie": True},
            {"follower_id": A, "following_id": C, "is_bestie": False},
            {"follower_id": C, "following_id": A, "is_bestie": False},
            {"follower_id": D, "following_id": C, "is_bestie": False}
        ],
        "mutual_besties": [{"a": {"id": A, "nickname": "소금이"}, "b": {"id": B, "nickname": "후추"}}]
    }

    page.route("**/api/feed", lambda route: route.fulfill(
        status=200, content_type="application/json", body=json.dumps(feed, ensure_ascii=False)))
    page.route("**/api/relations", lambda route: route.fulfill(
        status=200, content_type="application/json", body=json.dumps(relations, ensure_ascii=False)))

    page.goto(f"http://127.0.0.1:{PORT}/public/index.html", wait_until="networkidle")
    page.wait_for_timeout(600)

    check("API 모드: 피드 3건만 표시(시드 미사용)", page.locator(".post").count() == 3, page.locator(".post").count())
    check("API 모드: 서버 status_tag 표시", page.locator(".status-tag").count() == 2, page.locator(".status-tag").count())
    check("API 모드: 명제가 서버 값", "서버 데이터 명제" in page.locator("#debateTopic").inner_text())

    page.click('[data-tab="graph"]')
    page.wait_for_timeout(600)
    check("API 모드: 노드 4개(uuid)", page.locator(".gnode").count() == 4, page.locator(".gnode").count())
    check("API 모드: 엣지 4 path (베프 2 + 맞팔 1 + 일방 1)", page.locator(".gedge").count() == 4, page.locator(".gedge").count())
    check("API 모드: 쌍방 베프 하트", page.locator(".gheart").count() == 1, page.locator(".gheart").count())
    page.click(f'.gnode[data-agent="{A}"]')
    page.wait_for_timeout(400)
    chem = page.locator(".chem-row").count()
    first = page.locator(".chem-row").first.inner_text().replace("\n", " ")
    print("  API 모드 케미:", chem, first)
    check("API 모드: 케미 3행", chem == 3, chem)
    check("API 모드: 1위 후추 99%", "후추" in first and "99%" in first, first)
    check("API 모드: 팔로워/베프 표시",
          "베프" in page.locator("#relCard .rel-stats").inner_text())
    check("API 모드: pageerror 없음", not errors, str(errors))
    ctx.close()


def main():
    httpd = start_server()
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(args=["--no-sandbox"])
            run_js_tests(browser)
            run_api_tests(browser)
            run_mobile_ui(browser)
            run_api_mode_ui(browser)
            browser.close()
    finally:
        httpd.shutdown()
        httpd.server_close()

    print("\n" + ("=" * 52))
    if FAILED:
        print(f"실패 {len(FAILED)}건:")
        for f in FAILED:
            print("  -", f)
        sys.exit(1)
    print("모든 검사 통과 ✅")


if __name__ == "__main__":
    main()
