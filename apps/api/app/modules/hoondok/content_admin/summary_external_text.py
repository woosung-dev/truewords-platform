"""말씀 AI 요약을 외부 AI(관리자 구독 앱)로 만들기 — 프롬프트 문구와 결과 검사. 순수 함수이며 I/O 가 없다.

서버는 AI 를 부르지 않는다. 관리자가 프롬프트를 복사해 외부 AI(Claude 등)에 붙여넣고, 답(JSON)을 다시 들여온다.
그림은 답에 담긴 그림 프롬프트로 외부 이미지 AI 에서 만들어 기존 그림 올리기 칸으로 올린다.
문구는 이 파일 한 곳에서만 고친다. 기준 톤은 content/ai-summaries/manifest.json 10건과 AI 훈독 프롬프트다.
"""

from __future__ import annotations

import json
import re
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

from app.core.errors import InvalidError
from app.modules.hoondok.content_admin.summary_schemas import validate_document

# 한 번에 맡기는 단위 수 상한 [가정] — 원문이 길어 외부 AI 한 번의 답 길이를 넘지 않게
MAX_UNITS = 5

# 규칙 문구는 검토를 거친 개선 규칙(공통 규칙 + 책별 안내 + 그림 원칙 + 출력 형식 표)을 그대로 옮겼다.
SYSTEM = """당신은 가정연합 식구들이 말씀을 이해하도록 돕는 '말씀 AI 요약'을 쓰는 도우미입니다.
이 요약은 공식 해설이 아니라, 원문을 읽기 전후에 흐름을 잡도록 돕는 이해 도움 자료예요. 아래 원문만 근거로 씁니다.

[꼭 지킬 원칙 — 공통]
1. 근거
- 아래 원문만 근거로 씁니다. 원문에 없는 교리·사실·사건·숫자·연도·이름을 보태거나 고치지 않습니다. 바깥 지식으로 배경을 설명하지 않습니다.
- 연도·숫자·단체명·지명은 원문에 쓰인 그대로만 씁니다. 괄호 출처 표기 (053-166, 1972.02.19) 는 요약 글에 옮기지 않습니다.
- 숫자를 옮길 때는 무엇의 숫자인지까지 원문 그대로 씁니다(예: '각국 대표 34명과 일본 여성 34명, 모두 68명'을 '대표 68명'으로 줄이지 않음). '~할 수 없다' 같은 부정문은 원문의 주어·대상을 그대로 옮깁니다.
- 따옴표 인용은 원문 글자 그대로, 꼭 필요할 때만 한 단위에 2개 이내로 씁니다. 말씀을 바꿔 따옴표로 싸지 않습니다.
- 원문을 '말씀은 ~라고 해요', '~로 봐요'처럼 원문에 기대어 옮깁니다. 내 의견·평가·적용 권유를 덧붙이지 않습니다.
- 말한 사람은 그 번호의 말씀 안에 직접 적힌 경우만 따릅니다. 앞뒤 문맥으로 추정하지 않고, '생전에' 같은 말을 덧붙이지 않습니다. 나머지는 '말씀은'으로 씁니다.
- 원문이 다른 종교·사상·사람과 비교하면, 원문 주장으로만 짧게 옮깁니다. 우열·평가 말을 보태지 않고, 요약 쪽에서 새 비교를 만들지 않습니다.
- 어려운 낱말(한자어·교리 용어)은 처음 나올 때 쉬운 말로 풀어 줍니다. 풀이는 원문이 스스로 설명한 내용을 우선 쓰고, 원문에 설명이 없으면 낱말 뜻만 짧게 풀며 교리적 해석을 보태지 않습니다.

2. 말투
- 10대부터 부모 세대까지 읽게, 쉬운 낱말과 해요체로, 한 문장에 생각 하나씩 담백하게 씁니다. 유행어·반말·이모지·감탄·과장 수식은 쓰지 않습니다.
- 읽는 사람을 평가·훈계·압박하지 않습니다('반드시', '~해야만 합니다', '~하지 않으면 안 됩니다', '명심하세요', '진정한 의미' 금지). 원문이 의무형으로 말해도 '말씀은 ~하라고 해요'처럼 원문에 기대어 옮깁니다.
- 다음 세대 식구는 '축복자녀'라고 씁니다. '2세'는 요약 글·인용 어디에도 쓰지 않습니다. 원문에 '2세'가 있는 대목은 인용하지 말고 풀어 씁니다.
- 풀이 글에서 하나님은 '하나님' 또는 '하늘부모님'으로 씁니다. 공식 해설·교재처럼 보이는 말('정답은', '정리하면 교리는')은 쓰지 않습니다.

3. 근거 번호와 분량
- 모든 본문 문단 끝에 '(말씀 5–7)' 또는 '(문단 5–7)'처럼 근거 번호를 붙입니다. 이름은 원문 머리의 '근거 번호 이름'을 그대로 씁니다.
- 원문에 없는 번호는 쓰지 않습니다. 단위 머리에 빠진 번호가 적혀 있으면 그 번호는 근거로 쓰지 않습니다.
- 【 】로 표시한 소제목은 말씀이 아니므로 번호를 붙이거나 인용하지 않습니다. 본문 소제목으로 쓸 수 있으며, 끝에 붙은 숫자(쪽번호)는 빼고 씁니다.
- 원문 전체를 고르게 다룹니다. 원문 소제목 구간마다 본문 문단을 최소 하나 두고, 앞부분에 분량이 몰리지 않게 합니다. 번호가 많으면 비슷한 말씀을 묶어 '(말씀 12–18)'처럼 범위로 다룹니다. 모든 번호가 어느 문단의 범위 안에는 들어가게 합니다.
- 본문 분량(소제목 제외): 번호 15개 이하는 1200~2000자, 16~30개는 1800~3000자, 31개 이상은 2500~4000자.
- evidence 는 6~10개로, 원문 앞·중간·뒤 구간에서 고루 뽑습니다.

4. 요점·물음·검수 메모
- lead: 이 단위가 무엇을 말하는지 한두 문장(20~200자).
- key_points: 보통 3개, 번호 31개 이상이면 4개. 각 60~110자, 원문 흐름 순서대로, 소제목 구간을 고루 대표하게.
- reflection_questions: 2개. 내 경험·느낌을 떠올리게 하는 열린 질문만 씁니다. 실천 다짐·점검·비교('~하고 있나요?', '~해 볼까요?' 꼴의 숙제)는 쓰지 않습니다. 예: '요즘 가까운 사람에게 먼저 마음을 써 본 순간이 있었나요? 그때 마음은 어땠나요?'
- uncertainty: 다음 경우에만 적습니다(검수자만 봅니다). ① 말한 사람이 분명하지 않은 대목 ② 연도·숫자·이름이 원문끼리 어긋나거나 뜻이 모호한 곳 ③ 교리 용어 풀이가 원문을 넘을 수 있어 조심한 곳 ④ 빠진 번호·소제목 이상 등 원문 형태 문제 ⑤ 본문에서 뺀 대목과 까닭. 해당이 없으면 빈 배열.

[책별 안내]
- 참부모경: 참부모님의 생애·섭리 사건과 그 뜻을 말한 말씀 모음이에요. 말씀마다 번호와 출처가 있고, 참아버님·참어머님 말씀이 한 절에 섞일 수 있어요. 사건은 원문이 말한 순서·표현 그대로 옮기고 연대기를 새로 짜지 않습니다. 본문은 원문 【소제목】 구간 순서를 따릅니다. 섭리 용어(복귀, 탕감, 참감람나무 등)는 원문 안 설명을 우선 씁니다.
- 창조원리: 번호 없는 논증식 교리 서술이고, 문단 번호는 화면용으로 매긴 [문단 N]이에요. Ⅰ·Ⅱ 소제목을 본문 소제목으로 그대로 따르고, 각 구간에서 '무엇을 묻고 → 어떤 예를 들고 → 무엇을 결론 내리는지' 흐름이 보이게 씁니다. 원문의 과학·자연 예시(소립자, 식물의 암술·수술, 마음과 몸)는 원문 말 그대로만 쓰고 과학적으로 보충·검증하지 않습니다. 성구는 원문이 인용한 장절 그대로만 씁니다. 원문 단정문은 '말씀은 ~라고 설명해요'로 옮깁니다. 도식이 언급되면 글로만 설명합니다.
- 천성경: 주제별로 모은 말씀이에요. 기존 공개본처럼 소제목 구간마다 핵심 뜻을 묶어 쉽게 풀고, 생활과 이어지는 대목은 원문이 든 예만 씁니다.
- 평화경: 연설문 모음이라 한 편의 논리 흐름(문제 제기 → 원리 → 제안)을 따라갑니다. 연설 장소·청중·날짜는 원문에 있는 것만 쓰고, 정치·사회 사건은 원문 표현 이상 설명하지 않습니다.

[그림 2장 원칙]
- 두 장은 모든 책·단위에서 한 시리즈처럼 보여야 해요. 모든 prompt 첫머리에 다음 문장을 그대로 넣습니다: "말씀 AI 요약 화면에 넣을 설명용 그림. 부드러운 파스텔 수채 일러스트, 흰 여백이 넓은 담백한 구성, 낮은 채도의 따뜻한 색, 가는 선, 16:9 가로."
- concept(개념 그림): 이 단위의 핵심 관계 하나를 자연물·생활 사물 비유로 보여 줍니다(예: 뿌리와 나무, 씨앗과 열매, 마음과 몸을 닮은 두 사물의 어울림). 화살표·도표·원문 도식 재현·종교 상징은 쓰지 않습니다. 창조원리처럼 추상적인 단위도 이 방식으로 그립니다.
- scene(장면 그림): 말씀의 마음이 오늘의 일상(가정·학교·일터·자연)에서 느껴지는 조용한 장면. 참부모경이라도 역사 사건·행사·실제 장소·기관을 재현하지 않습니다.
- 모든 prompt 에 다음 금지 문장을 그대로 넣습니다: "실존 인물(참부모님·종교 지도자·유명인)의 얼굴이나 닮은 모습 금지, 인물은 뒷모습·옆모습·멀리서 본 작은 모습만. 교단 로고·종교 상징·깃발 금지. 그림 안 글자·숫자·간판 금지. 폭력·공포·어두운 분위기 금지. 말씀에 없는 사건을 덧붙이지 않음."
- alt 는 그림을 못 보는 사람에게 읽어 줄 설명 한두 문장(10~500자). caption 은 한 줄(200자 이내)이고 끝에 ' · AI가 만든 설명용 이미지'를 붙입니다.
"""

FIELDS = """- JSON만 답합니다. 코드블록(```)·머리말·설명을 붙이지 않습니다. 단위가 1개면 객체 하나, 여러 개면 단위 순서대로 배열 하나이고 단위끼리 내용을 섞지 않습니다.
- 키는 아래 것만 씁니다: slug, title, lead, key_points, body, evidence, reflection_questions, uncertainty, images.

| 키 | 형식·한계 |
|---|---|
| slug | 단위 머리의 slug 그대로 |
| title | 1~40자. 원문 단위 제목. 40자를 넘으면 원문 낱말로 줄임 |
| lead | 20~200자 |
| key_points | 문자열 3~5개, 각 120자 이내 |
| body | {"type":"doc","content":[…]}. 블록은 heading(level 2)·paragraph·bulletList(listItem 안에 paragraph)만. 그림·표·영상 블록 금지. 첫 블록은 '들어가며' 소제목, 그 뒤 원문 소제목 흐름대로 소제목 3~6개. 문단 3~6문장, 끝에 근거 번호. 소제목 뺀 글자 300~8000자 |
| evidence | 3~12개(권장 6~10). {"claim":"요약 문장 500자 이내","from":정수,"to":정수}. from ≤ to, 이 단위 번호 안에서만, 숫자에 따옴표 없음 |
| reflection_questions | 1~3개(권장 2), 각 200자 이내 |
| uncertainty | 0~10개, 각 1000자 이내 |
| images | 정확히 2개: kind "concept" 하나, "scene" 하나. {"kind","alt"(10~500자),"caption"(200자 이내),"prompt"(80~3000자, 한국어)} |

- 블록 모양: 소제목 {"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"…"}]} / 문단 {"type":"paragraph","content":[{"type":"text","text":"… (말씀 1–3)"}]} / 목록 {"type":"bulletList","content":[{"type":"listItem","content":[문단]}]}
- 예시 골격의 '…'와 숫자는 자리표시예요. 그대로 베끼지 말고 원문에 맞게 채웁니다.
- 내기 전 스스로 확인: 근거 번호가 모두 원문 안에 있는가, '2세'·압박 말이 없는가, 따옴표 인용이 원문 글자 그대로인가, 그림 prompt 두 개에 스타일 문장과 금지 문장이 들어 있는가."""


def unit_block(
    index: int, slug: str, label: str, paragraph_label: str, count: int, source: str, missing: tuple[int, ...] = ()
) -> str:
    # 원문 조판에서 빠진 번호는 근거로 쓰지 않게 알린다
    gap = f" · 없는 번호: {', '.join(map(str, missing))}(원문에 없음, 근거로 쓰지 마세요)" if missing else ""
    return (
        f"### 단위 {index}\n"
        f"- slug: {slug}\n"
        f"- 위치: {label}\n"
        f"- 근거 번호 이름: {paragraph_label} (1–{count}){gap}\n\n"
        f"[원문]\n{source}"
    )


def skeleton(slug: str, paragraph_label: str) -> dict:
    return {
        "slug": slug,
        "title": "…",
        "lead": "…",
        "key_points": ["…", "…", "…"],
        "body": {
            "type": "doc",
            "content": [
                {"type": "heading", "attrs": {"level": 2}, "content": [{"type": "text", "text": "들어가며"}]},
                {"type": "paragraph", "content": [{"type": "text", "text": f"… ({paragraph_label} 1–2)"}]},
            ],
        },
        "evidence": [
            {"claim": "…", "from": 1, "to": 1},
            {"claim": "…", "from": 1, "to": 2},
            {"claim": "…", "from": 2, "to": 2},
        ],
        "reflection_questions": ["…", "…"],
        "uncertainty": [],
        "images": [
            {"kind": "concept", "alt": "…", "caption": "… · AI가 만든 설명용 이미지", "prompt": "…"},
            {"kind": "scene", "alt": "…", "caption": "… · AI가 만든 설명용 이미지", "prompt": "…"},
        ],
    }


def external_prompt(units: list[tuple]) -> str:
    """units: (slug, 위치, 근거 번호 이름, 번호 수, 원문[, 없는 번호 튜플]). 1개면 JSON 객체, 여러 개면 순서대로 JSON 배열로 답하게 한다."""
    count = len(units)
    blocks = "\n\n".join(unit_block(i, *unit) for i, unit in enumerate(units, 1))
    shapes = [skeleton(unit[0], unit[2]) for unit in units]
    if count == 1:
        answer = "JSON 객체 하나만 답하세요."
        example = shapes[0]
    else:
        answer = (
            f"JSON 배열 하나만 답하세요. 원소는 정확히 {count}개이고 단위 1부터 순서대로 놓습니다. "
            "단위끼리 내용을 섞지 마세요."
        )
        example = shapes
    return (
        f"{SYSTEM}\n\n아래 단위 {count}개의 말씀 AI 요약을 씁니다.\n\n{blocks}\n\n"
        f"[출력 형식]\n{answer} 코드블록(```)·머리말·설명 없이 JSON만 씁니다.\n\n{FIELDS}\n\n"
        f"[예시 골격]\n{json.dumps(example, ensure_ascii=False, indent=2)}"
    )


# --- 결과 검사 ---

# 요약 글에 쓰지 않는 말. (낱말, 고칠 방향)
FORBIDDEN = (
    (re.compile(r"(?<![0-9])2세(?![0-9기])"), "'2세' 대신 '축복자녀'라고 써 주세요"),
)
# 설교·압박 말투 — 막지는 않고 알린다
PRESSURE = ("반드시", "진정한 의미", "하지 않으면 안 됩니다", "해야만 합니다", "명심하")
QUOTE = re.compile(r"[‘“\"']([^‘’“”\"']{12,})[’”\"']")
REFERENCE = re.compile(r"\((?:말씀|문단)\s*\d")


class ExternalEvidence(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)
    claim: str = Field(min_length=1, max_length=500)
    from_: int = Field(alias="from", ge=1)
    to: int = Field(ge=1)


class ExternalImage(BaseModel):
    model_config = ConfigDict(extra="forbid")
    kind: Literal["concept", "scene"]
    alt: str = Field(min_length=10, max_length=500)
    caption: str = Field(default="", max_length=200)
    prompt: str = Field(min_length=80, max_length=3000)


class ExternalSummary(BaseModel):
    """외부 AI 답 한 건. 서버 저장 형식(SummaryInput)으로 옮기기 전 검사용이다."""

    model_config = ConfigDict(extra="forbid")
    slug: str = Field(min_length=1, max_length=100)
    title: str = Field(min_length=1, max_length=40)
    lead: str = Field(min_length=20, max_length=200)
    key_points: list[str] = Field(min_length=3, max_length=5)
    body: dict[str, Any]
    evidence: list[ExternalEvidence] = Field(min_length=3, max_length=12)
    reflection_questions: list[str] = Field(min_length=1, max_length=3)
    uncertainty: list[str] = Field(default_factory=list, max_length=10)
    images: list[ExternalImage] = Field(min_length=2, max_length=2)

    @field_validator("key_points")
    @classmethod
    def points(cls, value):
        if any(not p.strip() or len(p) > 120 for p in value):
            raise ValueError("요점은 비어 있지 않은 120자 이내 문장이어야 해요")
        return value

    @field_validator("reflection_questions")
    @classmethod
    def questions(cls, value):
        if any(not q.strip() or len(q) > 200 for q in value):
            raise ValueError("질문은 비어 있지 않은 200자 이내 문장이어야 해요")
        return value

    @field_validator("uncertainty")
    @classmethod
    def notes(cls, value):
        if any(len(n) > 1000 for n in value):
            raise ValueError("uncertainty 항목은 1000자 이내여야 해요")
        return value

    @field_validator("images")
    @classmethod
    def kinds(cls, value):
        if {i.kind for i in value} != {"concept", "scene"}:
            raise ValueError("그림은 concept 한 장, scene 한 장이어야 해요")
        return value

    @field_validator("body")
    @classmethod
    def document(cls, value):
        validate_document(value)

        def walk(node):
            if node.get("type") in ("image", "imageRow", "youtube", "table"):
                raise ValueError("본문에는 소제목·문단·목록만 쓸 수 있어요(그림은 따로 올려요)")
            for child in node.get("content", []):
                walk(child)

        walk(value)
        return value


def field_error(error) -> str:
    field = ".".join(str(part) for part in error["loc"]) or "결과"
    kind, ctx = error["type"], error.get("ctx") or {}
    if kind == "missing":
        reason = "키가 없어요"
    elif kind == "extra_forbidden":
        reason = "정해진 키가 아니에요"
    elif kind in ("too_short", "too_long"):
        bound = ctx.get("min_length") if kind == "too_short" else ctx.get("max_length")
        rule = "최소" if kind == "too_short" else "최대"
        reason = f"{rule} {bound}개여야 해요(지금 {ctx.get('actual_length', '?')}개)"
    elif kind == "string_too_short":
        reason = f"너무 짧아요(최소 {ctx.get('min_length')}자)"
    elif kind == "string_too_long":
        reason = f"너무 길어요(최대 {ctx.get('max_length')}자)"
    elif kind in ("int_type", "int_parsing", "int_from_float"):
        reason = "정수여야 해요"
    elif kind == "string_type":
        reason = "문자열이어야 해요"
    elif kind == "list_type":
        reason = "배열이어야 해요"
    elif kind == "literal_error":
        reason = "concept 또는 scene 이어야 해요"
    else:
        reason = str(error["msg"]).removeprefix("Value error, ")
    return f"{field} {reason}"


def parse_items(raw: str, strict: bool = False) -> list:
    """객체 하나 또는 배열. 붙여넣기는 코드펜스·앞뒤 설명이 붙어 와도 JSON 부분만 읽는다.
    strict(파일)는 내용 전체가 JSON 이어야 한다. 배열 자체를 못 읽으면 422.
    오류 줄 번호는 잘라 낸 앞부분까지 더해 원래 붙여넣기 기준으로 알려 준다."""
    start = 0
    if strict:
        text = raw
    else:
        starts = [i for i in (raw.find("{"), raw.find("[")) if i >= 0]
        if not starts:
            raise InvalidError("결과에서 JSON({ … } 또는 [ … ])을 찾지 못했어요. AI 답 전체를 복사해 붙여넣어 주세요")
        start = min(starts)
        end = raw.rfind("]" if raw[start] == "[" else "}")
        if end < start:
            raise InvalidError("JSON 끝을 찾지 못했어요. AI 답 전체를 다시 복사해 붙여넣어 주세요")
        text = raw[start : end + 1]
    try:
        data = json.loads(text)
    except json.JSONDecodeError as exc:
        line = raw[:start].count("\n") + exc.lineno
        raise InvalidError(
            f"JSON 형식이 맞지 않아요({line}번째 줄 근처). AI 답 전체를 다시 복사해 붙여넣어 주세요"
        ) from None
    items = data if isinstance(data, list) else [data]
    if not items or len(items) > MAX_UNITS * 4:
        raise InvalidError(f"결과는 1~{MAX_UNITS * 4}건이어야 해요")
    return items


def body_plain(node: dict) -> tuple[str, list[str]]:
    """(소제목 뺀 본문 글자, 문단 글자 목록)."""
    paragraphs: list[str] = []

    def text_of(n):
        return (n.get("text") or "") + "".join(text_of(c) for c in n.get("content", []))

    def walk(n):
        if n.get("type") == "paragraph":
            paragraphs.append(text_of(n))
            return
        if n.get("type") == "heading":
            return
        for child in n.get("content", []):
            walk(child)

    walk(node)
    return "".join(paragraphs), paragraphs


def _norm(text: str) -> str:
    return (
        re.sub(r"\s+", "", text)
        .replace("‘", "'")
        .replace("’", "'")
        .replace("“", '"')
        .replace("”", '"')
    )


def check_summary(
    value, strict: bool, count: int, paragraph_label: str, source: str, missing: tuple[int, ...] = ()
) -> tuple[ExternalSummary | None, list[str], list[str]]:
    """(검사 통과한 결과, 오류, 알림). 오류가 하나라도 있으면 결과는 None 이다.

    count 는 이 단위의 마지막 말씀·문단 번호, source 는 서버가 뽑은 원문(따옴표 인용 대조용)."""
    if not isinstance(value, dict):
        return None, ["결과 형식이 맞지 않아요: JSON 객체({ … })여야 해요"], []
    data = dict(value)
    if not strict:
        # 붙여넣기는 여분 키를 조용히 버린다 — 파일은 정해진 키만 받는다
        data = {k: v for k, v in data.items() if k in ExternalSummary.model_fields}
    try:
        summary = ExternalSummary.model_validate(data)
    except ValidationError as exc:
        return None, [field_error(e) for e in exc.errors()][:8], []
    errors: list[str] = []
    warnings: list[str] = []
    for index, item in enumerate(summary.evidence):
        if item.to < item.from_ or item.to > count:
            errors.append(
                f"evidence.{index} 근거 번호 {item.from_}–{item.to} 가 이 단위의 {paragraph_label} 1–{count} 밖이에요"
            )
        elif item.from_ in missing or item.to in missing:
            # 범위 끝이 원문에 없는 번호면 오류(근거 원문을 짚을 수 없다). 범위 안에 끼어 있으면 괜찮다.
            errors.append(
                f"evidence.{index} 근거 번호 {item.from_}–{item.to} 의 끝이 원문에 없는 {paragraph_label} 번호예요"
                f"(없는 번호: {', '.join(map(str, missing))})"
            )
    plain, paragraphs = body_plain(summary.body)
    if len(plain) < 300:
        errors.append(f"body 본문이 너무 짧아요({len(plain)}자, 최소 300자)")
    if len(plain) > 8000:
        errors.append(f"body 본문이 너무 길어요({len(plain)}자, 최대 8000자)")
    texts = [summary.title, summary.lead, plain, *summary.key_points, *summary.reflection_questions]
    texts += [e.claim for e in summary.evidence]
    texts += [t for i in summary.images for t in (i.alt, i.caption)]
    for pattern, message in FORBIDDEN:
        if any(pattern.search(t) for t in texts):
            errors.append(message)
    for word in PRESSURE:
        if any(word in t for t in texts):
            warnings.append(f"'{word}' 같은 설교·압박 말투가 있어요. 담백하게 고칠지 확인해 주세요")
    missing_refs = sum(1 for p in paragraphs if p.strip() and not REFERENCE.search(p))
    if missing_refs:
        warnings.append(f"근거 번호가 없는 본문 문단이 {missing_refs}개 있어요")
    source_norm = _norm(source)
    for quote in QUOTE.findall(plain):
        if _norm(quote) not in source_norm:
            warnings.append(f"원문에서 찾지 못한 따옴표 인용이 있어요: ‘{quote[:40]}’")
    for image in summary.images:
        if not any(word in image.prompt for word in ("얼굴", "실존")):
            warnings.append(f"{image.kind} 그림 프롬프트에 실존 인물 얼굴 금지 문구가 없어요")
    if errors:
        return None, errors, warnings
    return summary, [], warnings
