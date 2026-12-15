"""SQLModel 메타데이터로 도메인별 Mermaid ERD HTML 을 만든다 (DB·네트워크 접속 없음).

사용: uv run --frozen python scripts/export_erd.py
새 테이블이 DOMAINS 에 없으면 실패한다. 도메인을 정해 넣고 다시 실행한다.
"""

from __future__ import annotations

import argparse
from collections import Counter
from contextlib import chdir
import html
import importlib
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from unittest.mock import patch


API_ROOT = Path(__file__).resolve().parent.parent
OUTPUT_PATH = (
    API_ROOT.parent.parent / "docs" / "architecture" / "diagrams" / "database-erd.html"
)
MERMAID_URL = "https://cdn.jsdelivr.net/npm/mermaid@12.4.1/dist/mermaid.esm.min.mjs"

# 탭 순서대로. 테이블은 정확히 한 도메인에 속한다.
DOMAINS: dict[str, tuple[str, list[str]]] = {
    "account": (
        "계정·관리자",
        ["users", "user_identities", "admin_users", "admin_audit_logs"],
    ),
    "chat": (
        "시연 챗·RAG·적재",
        [
            "research_sessions",
            "session_messages",
            "answer_citations",
            "answer_feedback",
            "chat_message_reactions",
            "search_events",
            "chatbot_configs",
            "data_source_categories",
            "ingestion_jobs",
            "answer_term_rules",
        ],
    ),
    "content": (
        "훈독 말씀·콘텐츠",
        [
            "content_rights",
            "daily_readings",
            "word_cards",
            "volume_sections",
            "hoondok_series_covers",
            "hoondok_source_snapshots",
            "hoondok_source_ranges",
            "ai_summary_units",
            "ai_summary_revisions",
            "ai_summary_assets",
            "hoondok_ai_daily_contents",
            "hoondok_ai_daily_images",
            "hoondok_ai_daily_schedule",
            "hoondok_bgm_tracks",
            "hoondok_notices",
            "hoondok_notice_categories",
            "reading_paths",
            "reading_path_steps",
        ],
    ),
    "records": (
        "훈독 내 기록",
        [
            "reading_positions",
            "passage_marks",
            "passage_highlights",
            "card_receipts",
            "card_collections",
            "card_collection_items",
            "hoondok_notes",
            "hoondok_read_ranges",
            "hoondok_meditation_records",
            "hoondok_meditation_shares",
            "jeongseong_periods",
            "jeongseong_readings",
            "jeongseong_closings",
            "mission_logs",
            "path_runs",
            "path_step_completions",
            "hoondok_user_prefs",
            "hoondok_user_personal",
            "hoondok_recent_searches",
            "notification_preferences",
            "push_subscriptions",
            "client_error_events",
        ],
    ),
    "ask": (
        "훈독 AI 질문·낭독",
        [
            "hoondok_ask_threads",
            "hoondok_ask_turns",
            "hoondok_ask_usage",
            "hoondok_public_questions",
            "hoondok_public_question_asks",
            "hoondok_public_question_bookmarks",
            "hoondok_public_question_feeds",
            "hoondok_public_question_settings",
            "hoondok_public_question_views",
            "hoondok_tts_usage",
        ],
    ),
}


def load_tables():  # noqa: ANN201 - SQLAlchemy Table 목록
    # export_openapi.py 와 같은 격리: 빈 cwd(.env 자동 로드 차단)·환경 비움·네트워크 차단.
    sys.path.insert(0, str(API_ROOT))
    with (
        TemporaryDirectory(prefix="truewords-erd-") as temporary_directory,
        chdir(temporary_directory),
        patch.dict(os.environ, {"GEMINI_API_KEY": "erd-export-only"}, clear=True),
        patch(
            "socket.socket.connect",
            side_effect=RuntimeError("ERD export forbids network access"),
        ),
        patch(
            "socket.socket.connect_ex",
            side_effect=RuntimeError("ERD export forbids network access"),
        ),
    ):
        for path in sorted((API_ROOT / "app" / "modules").rglob("*.py")):
            if path.name == "models.py" or path.name.endswith("_models.py"):
                importlib.import_module(
                    ".".join(path.relative_to(API_ROOT).with_suffix("").parts)
                )
        from sqlmodel import SQLModel

        return dict(SQLModel.metadata.tables)


def base_type(column) -> str:  # noqa: ANN001
    try:
        name = str(column.type)
    except Exception:  # noqa: BLE001 - 방언 없이 문자열화가 안 되는 타입
        name = type(column.type).__name__
    return name.split("(")[0].strip().lower().replace(" ", "_") or "unknown"


def entity_block(table) -> list[str]:  # noqa: ANN001
    lines = [f"  {table.name} {{"]
    for column in table.columns:
        keys = []
        if column.primary_key:
            keys.append("PK")
        if column.foreign_keys:
            keys.append("FK")
        if column.unique and not column.primary_key:
            keys.append("UK")
        key_text = f" {', '.join(keys)}" if keys else ""
        comment = ' "null"' if column.nullable and not column.primary_key else ""
        lines.append(f"    {base_type(column)} {column.name}{key_text}{comment}")
    lines.append("  }")
    return lines


def relationships(table) -> list[tuple[str, str, str, str]]:  # noqa: ANN001
    """(부모, 자식, mermaid 기호, FK 컬럼) 목록."""
    result = []
    for column in table.columns:
        for fk in column.foreign_keys:
            parent = fk.column.table.name
            left = "|o" if column.nullable else "||"
            right = "o|" if column.unique else "o{"
            result.append((parent, table.name, f"{left}--{right}", column.name))
    return result


def render(tables) -> str:  # noqa: ANN001
    assigned = [name for _, names in DOMAINS.values() for name in names]
    missing = sorted(set(tables) - set(assigned))
    unknown = sorted(set(assigned) - set(tables))
    duplicated = sorted(name for name, count in Counter(assigned).items() if count > 1)
    if missing or unknown or duplicated:
        raise SystemExit(
            f"DOMAINS 불일치: 없음={missing} 모델에 없음={unknown} 중복={duplicated}"
        )

    domain_of = {name: key for key, (_, names) in DOMAINS.items() for name in names}
    all_fks = [rel for table in tables.values() for rel in relationships(table)]
    ondelete = Counter(
        (fk.ondelete or "NO ACTION").upper()
        for table in tables.values()
        for column in table.columns
        for fk in column.foreign_keys
    )

    tabs = []
    for key, (label, names) in DOMAINS.items():
        own = set(names)
        lines = ["erDiagram"]
        for name in names:
            lines.extend(entity_block(tables[name]))
        rels = [rel for rel in all_fks if rel[1] in own or rel[0] in own]
        # 다른 탭의 테이블은 속성 없는 상자로만 그린다.
        stubs = sorted({end for rel in rels for end in rel[:2]} - own)
        lines.extend(f"  {name} {{\n  }}" for name in stubs)
        lines.extend(
            f'  {parent} {sym} {child} : "{col}"' for parent, child, sym, col in rels
        )
        tabs.append(
            {
                "key": key,
                "label": label,
                "count": len(names),
                "fks": sum(1 for rel in all_fks if rel[1] in own),
                "external": [
                    f"{name} ({DOMAINS[domain_of[name]][0]})" for name in stubs
                ],
                "source": "\n".join(lines),
            }
        )

    summary = " · ".join(f"{rule} {count}" for rule, count in ondelete.most_common())
    data = json.dumps(tabs, ensure_ascii=False).replace("</", "<\\/")
    return TEMPLATE.format(
        tables=len(tables),
        fks=len(all_fks),
        ondelete=html.escape(summary),
        mermaid_url=MERMAID_URL,
        data=data,
    )


TEMPLATE = """<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>TrueWords DB ERD</title>
<!-- scripts/export_erd.py 가 생성한다. 직접 고치지 않는다. -->
<style>
:root {{ color-scheme: light dark; --bg:#f7f7f5; --fg:#1d1d1b; --muted:#6b6b66; --line:#d9d9d4; --card:#fff; --accent:#2f5d50; }}
@media (prefers-color-scheme: dark) {{ :root {{ --bg:#151614; --fg:#ececea; --muted:#a3a39d; --line:#33342f; --card:#1d1e1b; --accent:#8cc4b2; }} }}
* {{ box-sizing: border-box; }}
body {{ margin:0; font:14px/1.5 -apple-system, BlinkMacSystemFont, "Pretendard", "Apple SD Gothic Neo", sans-serif; background:var(--bg); color:var(--fg); }}
header {{ padding:20px 24px 8px; }}
h1 {{ margin:0 0 4px; font-size:20px; }}
.meta {{ color:var(--muted); margin:0; }}
.stats {{ display:flex; flex-wrap:wrap; gap:8px; margin:12px 0 0; padding:0; list-style:none; }}
.stats li {{ background:var(--card); border:1px solid var(--line); border-radius:8px; padding:6px 12px; }}
.stats b {{ font-variant-numeric: tabular-nums; }}
nav {{ display:flex; flex-wrap:wrap; gap:6px; padding:12px 24px; position:sticky; top:0; background:var(--bg); border-bottom:1px solid var(--line); z-index:1; }}
nav button {{ font:inherit; border:1px solid var(--line); background:var(--card); color:var(--fg); border-radius:999px; padding:6px 14px; cursor:pointer; }}
nav button[aria-selected="true"] {{ background:var(--accent); border-color:var(--accent); color:var(--bg); }}
nav .spacer {{ flex:1; }}
main {{ padding:12px 24px 40px; }}
.note {{ color:var(--muted); margin:0 0 12px; }}
.canvas {{ background:var(--card); border:1px solid var(--line); border-radius:12px; overflow:auto; padding:16px; min-height:60vh; }}
.canvas.fit svg {{ max-width:100%; height:auto; }}
details {{ margin-top:12px; }}
pre {{ white-space:pre-wrap; font-size:12px; background:var(--card); border:1px solid var(--line); border-radius:8px; padding:12px; }}
</style>
</head>
<body>
<header>
  <h1>TrueWords DB ERD</h1>
  <p class="meta">apps/api SQLModel 메타데이터에서 생성. 실제 DB 는 Alembic revision 이 원본이다.</p>
  <ul class="stats">
    <li>테이블 <b>{tables}</b></li>
    <li>FK <b>{fks}</b></li>
    <li>ON DELETE: {ondelete}</li>
  </ul>
</header>
<nav id="tabs" role="tablist"><span class="spacer"></span><button type="button" id="fit">화면 맞춤</button></nav>
<main>
  <p class="note" id="note"></p>
  <div class="canvas fit" id="canvas" role="tabpanel"></div>
  <details><summary>Mermaid 원문</summary><pre id="source"></pre></details>
</main>
<script type="module">
import mermaid from "{mermaid_url}";
const tabs = {data};
const dark = matchMedia("(prefers-color-scheme: dark)").matches;
mermaid.initialize({{ startOnLoad: false, securityLevel: "strict", theme: dark ? "dark" : "neutral", er: {{ useMaxWidth: false }} }});
const nav = document.getElementById("tabs");
const canvas = document.getElementById("canvas");
const cache = new Map();
async function show(tab) {{
  for (const b of nav.querySelectorAll("[role=tab]")) b.setAttribute("aria-selected", String(b.dataset.key === tab.key));
  const ext = tab.external.length ? ` 속성 없는 상자는 다른 탭 테이블: ${{tab.external.join(", ")}}.` : "";
  document.getElementById("note").textContent = `테이블 ${{tab.count}}개 · 이 탭에서 나가는 FK ${{tab.fks}}개. "null" 표시는 NULL 허용 컬럼.${{ext}}`;
  document.getElementById("source").textContent = tab.source;
  if (!cache.has(tab.key)) cache.set(tab.key, (await mermaid.render(`erd-${{tab.key}}`, tab.source)).svg);
  canvas.innerHTML = cache.get(tab.key);
  history.replaceState(null, "", `#${{tab.key}}`);
}}
for (const tab of tabs) {{
  const b = document.createElement("button");
  b.type = "button"; b.role = "tab"; b.dataset.key = tab.key;
  b.textContent = `${{tab.label}} ${{tab.count}}`;
  b.addEventListener("click", () => show(tab));
  nav.insertBefore(b, nav.querySelector(".spacer"));
}}
document.getElementById("fit").addEventListener("click", (e) => {{
  const fit = canvas.classList.toggle("fit");
  e.currentTarget.textContent = fit ? "화면 맞춤" : "원본 크기";
}});
show(tabs.find((t) => `#${{t.key}}` === location.hash) ?? tabs[0]);
</script>
</body>
</html>
"""


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=OUTPUT_PATH)
    args = parser.parse_args()
    output = args.output.resolve()
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(render(load_tables()), encoding="utf-8")
    print(f"Exported: {output}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
