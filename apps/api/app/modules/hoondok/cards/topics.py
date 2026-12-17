"""책갈피 주제 태그 23개 — word_cards.topic 에 쓰는 이름과 같다.

웹의 맞춤 첫 말씀·요즘 마음·정성 주제 선택지(apps/web personal/options.ts·jeongseong/theme.ts)가 쓰는 태그의 합집합이다.
AI 훈독 편성 주제(QD)는 이 중 하나만 고른다.
"""

from typing import Literal, get_args

CardTopicTag = Literal[
    "가정",
    "부부",
    "자녀·부모",
    "효정",
    "참부모님",
    "기도",
    "하나님(하늘부모님)",
    "청년",
    "위하는 삶",
    "양심",
    "사명",
    "영계·영원",
    "평화",
    "용서",
    "사랑",
    "고난·인내",
    "믿음",
    "자연·만물",
    "위로",
    "감사",
    "희망",
    "겸손",
    "기쁨",
]

CARD_TOPIC_TAGS: tuple[str, ...] = get_args(CardTopicTag)
