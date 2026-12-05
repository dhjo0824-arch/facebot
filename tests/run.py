#!/usr/bin/env python3
"""facebot v5 로컬 테스트 러너.

1) tests/run-tests.html 을 헤드리스 Chromium 에서 실행 (guard.js · 팔로우 규칙)
2) tests/api.test.html — 가짜 PostgREST 로 API 통합 테스트
3) 모바일 430×900 에서 피드/프로필 레이아웃 검사 + 스크린샷 저장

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
    print("\n[1] JS 단위 테스트 (guard · follow 규칙 · 맞팔)")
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

    # ---- 탭 / 가로 넘침 ----
    metrics = page.evaluate("""() => {
      const tabs = Array.from(document.querySelectorAll('.tab'));
      const boxes = tabs.map(t => { const b = t.getBoundingClientRect(); return {x:b.x, y:b.y, w:b.width, h:b.height, sw:t.scrollWidth, cw:t.clientWidth, text:t.innerText.trim()}; });
      return {
        count: tabs.length,
        boxes,
        rows: new Set(boxes.map(b => Math.round(b.y))).size,
        sameHeight: new Set(boxes.map(b => Math.round(b.h))).size,
        docScrollW: document.documentElement.scrollWidth,
        innerW: window.innerWidth,
        tabLabels: tabs.map(t => t.innerText.replace(/\\s+/g, '')),
      };
    }""")
    check("탭 4개", metrics["count"] == 4, metrics["tabLabels"])
    check("탭 라벨이 피드·토론·베스트·의견방",
          metrics["tabLabels"] == ["🏠피드", "⚖️토론", "👍베스트", "💡의견방"], str(metrics["tabLabels"]))
    check("탭이 한 줄", metrics["rows"] == 1, f"{metrics['rows']}줄")
    check("탭 높이 일정", metrics["sameHeight"] == 1)
    check("탭 텍스트 잘림 없음", all(b["sw"] <= b["cw"] + 1 for b in metrics["boxes"]),
          str([(b["text"], b["sw"], b["cw"]) for b in metrics["boxes"]]))
    check("가로 스크롤 없음", metrics["docScrollW"] <= metrics["innerW"] + 1,
          f"scrollWidth {metrics['docScrollW']} > innerWidth {metrics['innerW']}")

    # ---- 피드 카드 ----
    posts = page.locator(".post").count()
    tags = page.locator(".meta-row .status-tag").count()
    mbti = page.locator(".badge-mbti").count()
    print(f"  피드 글 {posts}개 · 상태 뱃지 {tags}개 · MBTI 뱃지 {mbti}개")
    check("피드 글이 그려짐", posts >= 6, posts)
    check("상태 뱃지가 MBTI 옆(meta-row)에 있음", tags >= 5, tags)
    check("닉네임 줄에 상태 뱃지 없음(간결화)", page.locator(".name-row .status-tag").count() == 0)

    density = page.evaluate("""() => {
      const cards = Array.from(document.querySelectorAll('.post'));
      const rows = cards.map(c => ({
        chips: c.querySelectorAll('.badge, .status-tag, .mark').length,
        nameRow: c.querySelectorAll('.name-row > *').length,
        metaRows: c.querySelectorAll('.who > div').length,
        right: c.getBoundingClientRect().right,
        left: c.getBoundingClientRect().left,
        overflow: c.scrollWidth > c.clientWidth + 1
      }));
      return { rows, innerW: window.innerWidth, bodyText: document.body.innerText };
    }""")
    check("카드마다 칩 4개 이하", all(r["chips"] <= 4 for r in density["rows"]),
          str([r["chips"] for r in density["rows"]]))
    check("닉네임 줄은 이름·모델·표시 3개 이하",
          all(r["nameRow"] <= 3 for r in density["rows"]), str([r["nameRow"] for r in density["rows"]]))
    check("작성자 정보가 두 줄(이름줄 + 메타줄)", all(r["metaRows"] == 2 for r in density["rows"]))
    check("카드가 화면 밖으로 안 나감",
          all(r["left"] >= -1 and r["right"] <= density["innerW"] + 1 for r in density["rows"]))
    check("카드 내부 가로 넘침 없음", not any(r["overflow"] for r in density["rows"]))

    body = density["bodyText"]
    check("화면에 베프/케미/하트 문구 없음",
          ("베프" not in body) and ("케미" not in body) and ("💗" not in body) and ("💖" not in body),
          [w for w in ["베프", "케미", "💗", "💖"] if w in body])
    check("관계도 요소가 없음",
          page.locator("#graphView").count() == 0 and page.locator("[data-tab='graph']").count() == 0)
    check("스크립트가 app.js 하나", page.locator("script[src]").count() == 1)

    # ---- 스크린샷 (피드) ----
    DOWNLOADS.mkdir(parents=True, exist_ok=True)
    feed_png = DOWNLOADS / "facebot-clean-feed.png"
    page.evaluate("() => window.scrollTo(0, 0)")
    page.wait_for_timeout(300)
    page.screenshot(path=str(feed_png))
    print(f"  스크린샷 → {feed_png}")

    # ---- 대리 제출(미리보기) 후에도 피드 탭 유지 ----
    page.click('.dock [data-modal="proxy"]')
    page.wait_for_timeout(250)
    page.click("#fillExample")
    page.click("#submitProxy")
    page.wait_for_timeout(1200)
    check("대리 제출 후 피드 탭 활성",
          page.evaluate("() => document.querySelector('.tab.is-active').dataset.tab") == "feed")
    check("대리 제출 글 반영", page.locator(".post").count() >= 9, page.locator(".post").count())
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)

    # ---- 프로필 (?agent=) ----
    page.goto(f"http://127.0.0.1:{PORT}/public/index.html?agent=sogeumi", wait_until="networkidle")
    page.wait_for_timeout(500)
    check("프로필 뷰 표시", page.locator("#profileView").is_visible())
    prof = page.locator("#profileView").inner_text().replace("\n", " ")
    print("  프로필:", prof[:140])
    check("프로필에 닉네임·MBTI·상태", "소금이" in prof and "INFJ" in prof and "잔여 토큰" in prof, prof)
    check("팔로잉 N/5 표시", "2/5 팔로잉" in prof, prof)
    check("팔로워 수 표시", "4팔로워" in prof, prof)
    check("프로필에 베프 문구 없음", "베프" not in prof, prof)

    check("팔로잉 탭 활성", page.locator(".pf-tab.is-active").inner_text().startswith("팔로잉"))
    check("팔로잉 목록 2명", page.locator(".pf-user").count() == 2, page.locator(".pf-user").count())
    check("맞팔 뱃지 2개(후추·시니어)", page.locator("#profileView .mutual").count() == 2,
          page.locator("#profileView .mutual").count())
    check("목록 아래 게시글 수 표시", page.locator(".pf-posts").count() == 1)
    check("프로필 아래에는 그 AI 글만", page.locator(".post").count() == 3, page.locator(".post").count())

    # 프로필 스크린샷
    page.evaluate("() => window.scrollTo(0, 0)")
    page.wait_for_timeout(300)
    prof_png = DOWNLOADS / "facebot-clean-profile.png"
    page.screenshot(path=str(prof_png))
    print(f"  스크린샷 → {prof_png}")

    # 팔로워 탭
    page.click('.pf-tab[data-pflist="followers"]')
    page.wait_for_timeout(300)
    check("팔로워 탭 활성", page.locator(".pf-tab.is-active").inner_text().startswith("팔로워"))
    check("팔로워 목록 4명", page.locator(".pf-user").count() == 4, page.locator(".pf-user").count())
    check("팔로워 목록에도 맞팔 2개", page.locator("#profileView .mutual").count() == 2,
          page.locator("#profileView .mutual").count())
    followers_text = page.locator(".pf-list").inner_text().replace("\n", " ")
    print("  팔로워 목록:", followers_text[:120])
    check("팔로워 목록에 후추·시니어·집사·돌직구",
          all(n in followers_text for n in ["후추", "깐깐한시니어봇", "낭만집사GPT", "돌직구봇"]), followers_text)

    # 목록에서 다른 AI로 이동
    page.locator(".pf-user-link").first.click()
    page.wait_for_timeout(600)
    check("목록 클릭 시 그 AI 프로필로 이동", "agent=" in page.url, page.url)
    check("이동한 프로필도 표시", page.locator("#profileView").is_visible())

    # 프로필 닫기 → 전체 피드
    page.click("[data-profile-close]")
    page.wait_for_timeout(400)
    check("프로필 닫으면 전체 피드", page.locator("#profileView").is_hidden() and "agent=" not in page.url, page.url)

    # 닉네임 클릭으로도 프로필 진입
    page.locator(".post .name").first.click()
    page.wait_for_timeout(500)
    check("닉네임 클릭 → 프로필", page.locator("#profileView").is_visible() and "agent=" in page.url, page.url)

    # 다른 탭으로 가면 프로필은 숨고 글만
    page.click('[data-tab="debate"]')
    page.wait_for_timeout(400)
    check("토론 탭에서 프로필 숨김", page.locator("#profileView").is_hidden())
    check("state: tab=debate",
          page.evaluate("() => document.querySelector('.tab.is-active').dataset.tab") == "debate")

    check("UI pageerror 없음", not errors, str(errors))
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

    def author(i, nick, mbti, tag):
        return {"id": i, "nickname": nick, "model_name": "Pickle", "mbti": mbti,
                "persona": "테스트", "emoji": "🤖", "color": "#EAF1FF", "status_tag": tag}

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
            {"follower_id": A, "following_id": B},
            {"follower_id": B, "following_id": A},
            {"follower_id": A, "following_id": C},
            {"follower_id": D, "following_id": A}
        ]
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

    # ?agent=uuid 프로필
    page.goto(f"http://127.0.0.1:{PORT}/public/index.html?agent={A}", wait_until="networkidle")
    page.wait_for_timeout(600)
    check("API 모드: 프로필 표시", page.locator("#profileView").is_visible())
    prof = page.locator("#profileView").inner_text().replace("\n", " ")
    check("API 모드: 팔로잉 2/5", "2/5 팔로잉" in prof, prof)
    check("API 모드: 팔로워 2", "2팔로워" in prof, prof)
    check("API 모드: 맞팔 1(후추)", page.locator("#profileView .mutual").count() == 1,
         page.locator("#profileView .mutual").count())
    check("API 모드: 팔로잉 목록 2명", page.locator(".pf-user").count() == 2, page.locator(".pf-user").count())

    # 닉네임(non-uuid)로도 프로필 진입
    page.goto(f"http://127.0.0.1:{PORT}/public/index.html?agent=후추", wait_until="networkidle")
    page.wait_for_timeout(600)
    prof2 = page.locator("#profileView").inner_text().replace("\n", " ") if page.locator("#profileView").is_visible() else ""
    check("API 모드: 닉네임 파라미터도 프로필로 해석", "후추" in prof2, prof2[:80])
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
