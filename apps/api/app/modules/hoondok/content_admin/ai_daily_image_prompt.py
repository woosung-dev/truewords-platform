"""AI 훈독 그림 프롬프트 — 관리자가 자기 AI(ChatGPT·Gemini 등)에 붙여넣어 그림을 만들게 하는 지시문.

문구는 이 파일 한 곳에서만 고친다. 서버는 그림을 직접 만들지 않는다.
"""

from app.modules.hoondok.content_admin.ai_daily_schemas import AiDailyDraft

# 그림 종류별 추천 자리 — 개념 비유는 발견(풀이), 일상 장면은 적용 화면. 둘 다 AI 해설 상자 안 해설 위다.
DEFAULT_PLACEMENT = {"scene": "s3", "concept": "s2"}
PLACEMENT_LABELS = {"s2": "발견", "s3": "적용"}

SCENES = {
    "scene": (
        "일상 장면. 위 '삶에 적용'과 '오늘의 문장'이 드러나는 하루의 구체적인 한 장면"
        "(집·학교·일터·길 가운데 이 말씀에 가장 맞는 곳)을 골라 그려 주세요. "
        "오늘 말씀의 마음이 표정이 아니라 자세와 빛으로 느껴지게 해 주세요."
    ),
    "concept": (
        "개념 비유. 오늘 말씀의 관계나 원리를 한눈에 보여 주는 단순한 비유 그림으로 만들어 주세요. "
        "예: 두 개의 퍼즐 조각이 꼭 맞물리는 모습으로 '하늘부모님(제1 존재)'과 '나(제2 존재)'가 "
        "떨어질 수 없이 이어진 관계를 표현하고, 맞물린 자리에서 따뜻한 빛이 번지게 해 주세요. "
        "배경은 밝은 하늘과 햇살, 들꽃이 있는 풀밭처럼 평안하게 해 주세요."
    ),
}
STYLES = {
    "watercolor": "맑은 수채화. 물감이 부드럽게 번지고 종이 질감이 살짝 보이게.",
    "soft_illust": "부드러운 디지털 일러스트. 파스텔 톤, 둥근 형태, 따뜻한 빛 번짐.",
    "photo": "자연광 사진 느낌. 얕은 심도, 실제 장소 같은 자연스러움. 인물의 얼굴은 보이지 않게.",
    "flat": "단순한 평면 일러스트. 색 수를 줄이고 깔끔한 도형으로.",
}
PEOPLE = {
    "youth": "20~30대 청년 한 명(크림색·연한 베이지 옷).",
    "family": "부부 또는 부모와 아이가 함께하는 가족.",
    "all_ages": "어린이부터 어르신까지 여러 세대가 함께.",
    "none": "사람 없이 자연과 사물만.",
}
HEAVEN_PARENT = {
    "light": "하늘부모님은 사람 모습으로 그리지 말고, 하늘에서 내려오는 따뜻한 빛과 햇살로만 표현해 주세요.",
    "human": (
        "하늘부모님은 얼굴이 드러나지 않는 부드러운 빛의 형상(실루엣)으로, "
        "사람을 감싸 안는 모습으로 표현해 주세요."
    ),
    "symbol": "하늘부모님은 사람 모습 대신 해·빛줄기 같은 단순한 상징으로 표현해 주세요.",
}
RATIOS = {"16:9": "16:9 가로", "4:5": "4:5 세로", "1:1": "1:1 정사각"}
RULES = (
    "오늘 말씀의 뜻 안에서만 그려 주세요. 말씀에 없는 장면·사건·교리를 덧붙이지 마세요.",
    "실존 인물이나 종교 지도자의 얼굴·닮은 모습을 그리지 마세요. 인물은 뒷모습·옆모습·멀리서 본 모습으로 그려 주세요.",
    "폭력·공포·어둡고 무거운 분위기를 넣지 마세요.",
    "밝고 따뜻한 색감(햇살·크림색·연한 하늘색·연두)으로, 보는 사람이 평안해지게 해 주세요.",
    "결과는 그림 한 장만 주세요.",
)


# 글을 쓴 AI가 준 장면 묘사(image_prompt) 앞뒤에 붙이는 고정 문장. 문구는 여기서만 고친다.
FIXED_HEAD = "오늘 훈독 화면에 넣을 그림. 부드러운 파스텔 수채 일러스트, 흰 여백이 넓은 담백한 구성, 낮은 채도의 따뜻한 색, 가는 선, 16:9 가로."
FIXED_TAIL = (
    "하늘부모님은 사람 모습으로 그리지 않고 따뜻한 빛으로만 표현. "
    "실존 인물(참부모님·종교 지도자·유명인)의 얼굴이나 닮은 모습 금지, 인물은 뒷모습·옆모습·멀리서 본 작은 모습만. "
    "교단 로고·종교 상징·깃발 금지. 그림 안 글자·숫자·간판 금지. 폭력·공포·어두운 분위기 금지. "
    "말씀에 없는 사건을 덧붙이지 않음."
)


def draft_image_prompt(scene: str) -> str:
    """저장된 장면 묘사를 고정 첫 문장·끝 문장 사이에 넣는다."""
    return f"{FIXED_HEAD}\n\n{scene}\n\n{FIXED_TAIL}"


def image_prompt(
    draft: AiDailyDraft,
    location: str,
    kind: str,
    style: str,
    people: str,
    heaven_parent: str,
    ratio: str,
    text_in_image: str,
) -> tuple[str, str]:
    """(프롬프트, 추천 자리)를 돌려준다. 순수 함수라 옵션 반영을 그대로 시험한다."""
    placement = DEFAULT_PLACEMENT[kind]
    # 사람이 없는 그림에 하늘부모님만 사람 형상으로 나오지 않게 빛으로 바꾼다 [가정]
    if people == "none" and heaven_parent == "human":
        heaven_parent = "light"
    if text_in_image == "short":
        text = (
            f"짧은 한국어 글귀 한 줄만 넣을 수 있어요(예: 오늘 제목 '{draft.title}' 또는 조각 이름). "
            "그 밖의 글자·숫자·로고는 넣지 마세요."
        )
    else:
        text = "그림 안에 글자·숫자·로고를 넣지 마세요."
    rules = "\n".join(f"- {rule}" for rule in RULES)
    prompt = f"""[그림의 목적]
가정연합 식구들이 하루 7분 말씀을 훈독하는 앱의 '{PLACEMENT_LABELS[placement]}' 화면의 AI 해설 상자 안, 해설 글 위에 넣을 그림 한 장을 만들어 주세요.

[오늘 말씀] {location}
- 제목: {draft.title}
- 오늘의 문장: {draft.key_sentence}
- 말씀 풀이: {draft.discover_explanation}
- 삶에 적용: {draft.apply_explanation}

[그릴 장면]
{SCENES[kind]}

[그림 스타일]
{STYLES[style]}

[등장인물]
{PEOPLE[people]}

[하늘부모님 표현]
{HEAVEN_PARENT[heaven_parent]}

[화면 비율]
{RATIOS[ratio]}

[그림 속 글자]
{text}

[꼭 지켜 주세요]
{rules}"""
    return prompt, placement
