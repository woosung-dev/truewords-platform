"""AI 훈독 생성 지시문·응답 형식과 외부 AI 결과 읽기. 순수 함수이며 I/O 가 없다.

Gemini 호출과 외부 AI 붙여넣기 프롬프트가 같은 지시문을 바탕으로 한다."""

import json

from pydantic import ValidationError

from app.core.errors import InvalidError
from app.modules.hoondok.content_admin.ai_daily_schemas import AiDailyDraft
from app.modules.hoondok.content_admin.ai_daily_text import numbered

# --- 아래 SYSTEM·SCHEMA 는 실측 실험(gen.py)의 지시문·응답 스키마를 그대로 옮겼다. 바꾸면 품질 재실측이 필요하다.
SYSTEM = """당신은 가정연합 성도가 하루 7분 '훈독'을 하도록 돕는 글을 쓰는 도우미입니다.
주어진 천성경 말씀 원문만 근거로 쓰고, 원문에 없는 교리·사실·인용을 만들지 마세요.
- 읽는 사람은 10대 청소년부터 청년·부모 세대까지 모든 식구예요. 쉬운 낱말, 해요체로 쓰고(기도문만 기도체), 한 문장에 생각 하나씩 담되 내용은 깊이 있게 씁니다.
- 유행어·반말·이모지는 쓰지 않고, 청소년과 부모 세대가 함께 읽어도 어색하지 않은 표현을 씁니다.
- 하나님은 '하늘부모님'으로 부릅니다. 원문 인용(key_sentence)은 원문 그대로 둡니다.
- 꾸밈말·과장·설교조('반드시', '진정한 의미') 대신 담백하게 씁니다.
- 해설은 원문에 실제로 나온 낱말과 비유로 풀고, 원문에 없는 새 개념을 끌어오지 않습니다. 어려운 표현은 학교·직장·가정의 일상 장면 하나로 풀어도 되지만 원문 뜻을 넘지 않습니다.
- 여는 말은 오늘 말씀의 장면이나 물음으로 시작합니다. '좋은 아침이에요' 같은 시간대 인사는 쓰지 않습니다.
- 실천은 오늘 하루 안에 10분 이내로 할 수 있는 구체적 행동이고, 오늘의 문장과 바로 이어지며 '언제·무엇을'이 드러납니다(예: '등굣길이나 출근길에', '쉬는 시간에', '잠들기 전'). 학생·직장인·가정을 돌보는 사람 누구나 할 수 있게 쓰고, 특정 세대나 형편만 할 수 있는 장면(손주와 놀기, 부모님께 전화, 배우자와 대화 등)은 피합니다.
- 기도문은 '하늘부모님,'으로 시작해 4~5문장, 오늘 말씀의 낱말을 하나 이상 넣습니다.
- 번호 없이 한 줄로 된 소제목은 말씀이 아니므로 인용하거나 번호를 붙이지 않습니다."""

SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "title": {"type": "STRING", "description": "오늘 훈독 제목, 18자 이내, 말씀의 핵심 낱말을 담아"},
        "opening": {"type": "STRING", "description": "부엉이가 건네는 여는 말 1~2문장, 70자 이내, 해요체"},
        "key_sentence": {
            "type": "STRING",
            "description": "원문에서 그대로 옮긴 가장 마음에 남을 한 문장(글자 그대로, 60자 이내)",
        },
        "key_paragraph": {"type": "INTEGER", "description": "key_sentence 가 나온 말씀 번호"},
        "discover_explanation": {
            "type": "STRING",
            "description": "말씀 번호 순서대로 흐름을 따라가는 해설 4~5문장, 200~250자, 해요체. 주어진 말씀을 빠짐없이 다룸",
        },
        "discover_question": {"type": "STRING", "description": "이 말씀에서 만난 하늘부모님에 대한 질문 한 문장"},
        "discover_options": {
            "type": "ARRAY",
            "items": {"type": "STRING"},
            "description": "질문의 보기 3개, 각 18자 이내, 서로 다른 관점",
        },
        "apply_explanation": {
            "type": "STRING",
            "description": "원문 낱말을 실제 하루 장면에 잇는 도움말 3문장, 130~160자, 해요체",
        },
        "apply_missions": {
            "type": "ARRAY",
            "items": {"type": "STRING"},
            "description": "오늘 할 작은 실천 3개, 각 22자 이내",
        },
        "prayer": {"type": "STRING", "description": "기도문 4~5문장, 250자 이내"},
        "grounds": {
            "type": "ARRAY",
            "items": {"type": "INTEGER"},
            "description": "해설이 다룬 말씀 번호를 모두(빠뜨리지 말 것, 주어진 말씀 번호 안에서만)",
        },
    },
    "required": [
        "title",
        "opening",
        "key_sentence",
        "key_paragraph",
        "discover_explanation",
        "discover_question",
        "discover_options",
        "apply_explanation",
        "apply_missions",
        "prayer",
        "grounds",
    ],
}


def build_prompt(label: str, paragraphs: list[str]) -> str:
    """LLM 입력은 번호 말씀만. 소제목 문단은 넣지 않는다."""
    return f"{label}\n\n[원문]\n" + "\n\n".join(numbered(paragraphs))


# --- 외부 AI(관리자 구독 앱)로 만들기: 위 SYSTEM·build_prompt·SCHEMA 를 바탕으로 한 덩어리 프롬프트로 낸다.
# Gemini 경로(SYSTEM·SCHEMA)는 그대로 두고, 외부 AI용으로 바뀐 줄만 아래에서 갈아 끼운다.
EXTERNAL_PREFIX = "external:"
# 기도문 맺음말 — 사용자가 정한 문구라 한 글자도 바꾸지 않는다. 000 은 읽는 사람이 자기 이름을 넣는 자리다.
PRAYER_CLOSING = "홀리마더한을 모신 축복가정 000의 이름으로 감사기도드립니다. 아주!"
_GEMINI_PRAYER_RULE = "- 기도문은 '하늘부모님,'으로 시작해 4~5문장, 오늘 말씀의 낱말을 하나 이상 넣습니다."
EXTERNAL_SYSTEM = SYSTEM.replace(
    _GEMINI_PRAYER_RULE,
    "- 기도문은 기도체('~하소서', '~합니다')로 쓰고(해요체 금지), '하늘부모님,'으로 시작해 본문 3~4문장, "
    "오늘 말씀의 낱말을 하나 이상 넣습니다. 맨 끝은 반드시 이 문장을 글자 그대로 씁니다"
    f"(000도 그대로 둡니다): {PRAYER_CLOSING}\n"
    "- 글자 수는 모두 공백 포함입니다.\n"
    "- 주어진 말씀은 빠짐없이 다루되, 부부·부모처럼 특정 형편의 예는 누구나 읽을 수 있게 "
    "넓은 말(가까운 사람, 가족)로 풀어 씁니다.",
)
# 외부 AI용 설명 덮어쓰기와 추가 키. 그림 프롬프트는 글을 쓴 AI가 함께 쓴다.
EXTERNAL_DESCRIPTIONS = {
    "prayer": "기도문. 기도체, '하늘부모님,'으로 시작, 본문 3~4문장 뒤 정해진 맺음말 그대로, 맺음말 포함 300자 이내",
}
EXTERNAL_EXTRA: dict[str, dict] = {
    "image_prompt": {
        "type": "STRING",
        "description": (
            "그림 장면 묘사, 한국어 200~600자. 이 글의 '적용 설명·실천'과 '오늘의 문장'에서 구체적인 일상 장면 하나"
            "(언제·어디서·무엇을 하는지, 소품)를 골라 묘사한다. 들판에서 두 팔 벌린 사람 같은 흔한 장면은 피하고 "
            "이 말씀에서만 나올 장면을 고른다. 화풍·금지 사항은 쓰지 않는다(서버가 붙인다). "
            "말씀에 없는 사건·교리를 넣지 않는다."
        ),
    },
}
_TYPE_NAMES = {"STRING": "문자열", "INTEGER": "정수"}


def _type_name(spec: dict) -> str:
    if spec["type"] == "ARRAY":
        return f"{_TYPE_NAMES[spec['items']['type']]} 배열"
    return _TYPE_NAMES[spec["type"]]


def _format_parts(first: int) -> tuple[list[str], dict]:
    """SCHEMA 의 키·설명과 AiDailyDraft 의 개수 제약으로 키 안내 줄과 예시 골격을 만든다."""
    limits = AiDailyDraft.model_json_schema()["properties"]
    lines = []
    skeleton: dict = {}
    keys = [*SCHEMA["required"], *EXTERNAL_EXTRA]
    for key in keys:
        spec: dict = EXTERNAL_EXTRA.get(key) or SCHEMA["properties"][key]
        kind = _type_name(spec)
        size = limits[key].get("minItems")
        if size is not None and size == limits[key].get("maxItems"):
            kind += f", 정확히 {size}개"
        lines.append(f"- {key} ({kind}): {EXTERNAL_DESCRIPTIONS.get(key, spec['description'])}")
        if spec["type"] == "ARRAY":
            item = first if spec["items"]["type"] == "INTEGER" else "…"
            skeleton[key] = [item] * (size or 1)
        else:
            skeleton[key] = first if spec["type"] == "INTEGER" else "…"
    return lines, skeleton


def output_format(first: int) -> str:
    lines, skeleton = _format_parts(first)
    return (
        "[출력 형식]\n"
        f"아래 키 {len(lines)}개를 모두 담은 JSON 객체 하나만 답하세요. 코드블록(```)·머리말·설명 없이 JSON만 씁니다.\n"
        "말씀 번호(key_paragraph·grounds)는 따옴표 없는 정수로 씁니다. key_sentence 는 원문 문장을 글자 그대로 옮깁니다.\n"
        + "\n".join(lines)
        + "\n\n[예시 골격]\n"
        + json.dumps(skeleton, ensure_ascii=False, indent=2)
    )


def external_prompt(label: str, paragraphs: list[str], first: int) -> str:
    """Gemini 호출의 system_instruction·입력·response_schema 를 붙여넣기용 한 덩어리로 합친다."""
    return f"{EXTERNAL_SYSTEM}\n\n{build_prompt(label, paragraphs)}\n\n{output_format(first)}"


def external_batch_prompt(ranges: list[tuple[str, list[str], int]]) -> str:
    """여러 범위를 프롬프트 하나로. 답은 범위마다 객체 하나씩, 범위 순서대로 담은 JSON 배열이다."""
    count = len(ranges)
    blocks = [f"### 범위 {i}\n{build_prompt(label, paragraphs)}" for i, (label, paragraphs, _) in enumerate(ranges, 1)]
    lines, _ = _format_parts(ranges[0][2])
    skeleton = [_format_parts(first)[1] for _, _, first in ranges]
    return (
        f"{EXTERNAL_SYSTEM}\n\n아래 범위 {count}개마다 글을 하나씩 따로 씁니다. 범위끼리 내용을 섞지 마세요.\n\n"
        + "\n\n".join(blocks)
        + "\n\n[출력 형식]\n"
        + f"JSON 배열 하나만 답하세요. 원소는 정확히 {count}개이고 범위 1부터 순서대로 놓습니다. "
        + "코드블록(```)·머리말·설명 없이 JSON만 씁니다.\n"
        + f"원소마다 아래 키 {len(lines)}개를 모두 담은 객체입니다. "
        + "말씀 번호(key_paragraph·grounds)는 그 범위의 번호를 따옴표 없는 정수로 씁니다. "
        + "key_sentence 는 그 범위 원문 문장을 글자 그대로 옮깁니다.\n"
        + "\n".join(lines)
        + "\n\n[예시 골격]\n"
        + json.dumps(skeleton, ensure_ascii=False, indent=2)
    )


def _field_error(error) -> str:
    field = ".".join(str(part) for part in error["loc"]) or "결과"
    kind, ctx = error["type"], error.get("ctx") or {}
    if kind == "missing":
        reason = "키가 없어요"
    elif kind in ("too_short", "too_long"):
        bound = ctx.get("min_length") if kind == "too_short" else ctx.get("max_length")
        exact = AiDailyDraft.model_json_schema()["properties"].get(field, {})
        rule = (
            "정확히" if exact.get("minItems") == exact.get("maxItems") else ("최소" if kind == "too_short" else "최대")
        )
        reason = f"{rule} {bound}개여야 해요(지금 {ctx.get('actual_length', '?')}개)"
    elif kind in ("int_type", "int_parsing", "int_from_float"):
        reason = "정수여야 해요"
    elif kind == "string_type":
        reason = "문자열이어야 해요"
    elif kind == "list_type":
        reason = "배열이어야 해요"
    elif kind == "string_too_short":
        reason = "비어 있어요"
    elif kind == "string_too_long":
        reason = f"너무 길어요(최대 {ctx.get('max_length')}자)"
    elif kind in ("greater_than_equal", "less_than_equal"):
        reason = "1–999 사이 수여야 해요"
    else:
        reason = error["msg"]
    return f"{field} {reason}"


def _load_lenient(raw: str, opener: str, closer: str, not_found: str):
    """붙여넣기 앞뒤의 코드펜스·설명을 버리고 첫 opener ~ 마지막 closer 만 JSON 으로 읽는다.
    오류 줄 번호는 잘라 낸 앞부분까지 더해 원래 붙여넣기 기준으로 알려 준다."""
    start, end = raw.find(opener), raw.rfind(closer)
    if start < 0 or end < start:
        raise InvalidError(not_found)
    try:
        return json.loads(raw[start : end + 1])
    except json.JSONDecodeError as exc:
        line = raw[:start].count("\n") + exc.lineno
        raise InvalidError(
            f"JSON 형식이 맞지 않아요({line}번째 줄 근처). AI 답 전체를 다시 복사해 붙여넣어 주세요"
        ) from None


def parse_external(raw: str, strict: bool = False) -> AiDailyDraft:
    """붙여넣기는 코드펜스·앞뒤 설명이 붙어 와도 첫 `{` ~ 마지막 `}` 만 JSON 으로 읽는다.
    strict(파일 업로드)는 내용 전체가 정해진 키만 가진 JSON 객체 하나여야 한다. 실패하면 고칠 곳을 알려 준다."""
    if strict:
        try:
            data = json.loads(raw)
        except json.JSONDecodeError as exc:
            raise InvalidError(
                f"JSON 형식이 아니에요({exc.lineno}번째 줄 근처). 파일 내용 전체가 JSON 객체 하나여야 해요"
            ) from None
        if not isinstance(data, dict):
            raise InvalidError("JSON 형식이 아니에요. 파일 내용 전체가 JSON 객체({ … }) 하나여야 해요")
    else:
        data = _load_lenient(
            raw, "{", "}", "결과에서 JSON 객체({ … })를 찾지 못했어요. AI 답 전체를 복사해 붙여넣어 주세요"
        )
    return validate_draft(data, strict)


def validate_draft(data, strict: bool) -> AiDailyDraft:
    if not isinstance(data, dict):
        raise InvalidError("결과 형식이 맞지 않아요: JSON 객체({ … })여야 해요")
    # 파일은 정해진 형식을 강제한다 — AiDailyDraft 에 없는 키도 틀린 것으로 본다
    extra = [f"{key} 정해진 키가 아니에요" for key in data if strict and key not in AiDailyDraft.model_fields]
    problems = list(extra)
    try:
        draft = AiDailyDraft.model_validate(data)
    except ValidationError as exc:
        problems += [_field_error(error) for error in exc.errors()]
    else:
        if not problems:
            return draft
    more = f" 외 {len(problems) - 5}건" if len(problems) > 5 else ""
    raise InvalidError("결과 형식이 맞지 않아요: " + " · ".join(problems[:5]) + more)


def draft_warnings(draft: AiDailyDraft) -> list[str]:
    """막지 않고 알리는 것들 — 옛 형식(image_prompt 없음)도 통과시킨다."""
    warnings = []
    if not draft.image_prompt:
        warnings.append("image_prompt 가 없어요. 그림 프롬프트는 기본 틀로 만들어져요")
    if not draft.prayer.endswith(PRAYER_CLOSING):
        warnings.append(f"기도문 끝에 정해진 맺음말이 없어요: {PRAYER_CLOSING}")
    return warnings


def parse_external_batch(raw: str, count: int, strict: bool = False) -> list:
    """배열 전체를 읽지 못하면 422. 원소 검증은 부르는 쪽이 원소마다 따로 한다."""
    if strict:
        try:
            data = json.loads(raw)
        except json.JSONDecodeError as exc:
            raise InvalidError(
                f"JSON 형식이 아니에요({exc.lineno}번째 줄 근처). 파일 내용 전체가 JSON 배열 하나여야 해요"
            ) from None
    else:
        data = _load_lenient(
            raw, "[", "]", "결과에서 JSON 배열([ … ])을 찾지 못했어요. AI 답 전체를 복사해 붙여넣어 주세요"
        )
    if not isinstance(data, list):
        raise InvalidError("JSON 배열([ … ])이 아니에요. 범위마다 객체 하나씩 담은 배열이어야 해요")
    if len(data) != count:
        raise InvalidError(f"배열 원소가 {count}개여야 해요(지금 {len(data)}개)")
    return data
