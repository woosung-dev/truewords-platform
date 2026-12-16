"""별 판정 — 그날 훈독을 했는가(D4: 새김 + 기도로 마친 네 단계 훈독).

별·연속일·이번 주·월 기록·정성 진행률·함께 읽기·관리자 "훈독 완료"·알림 대상이 모두 이 조건 하나를 쓴다.

- 네 단계 훈독(`meditate`) 마침 기록은 날짜와 무관하게 별이다.
- 옛 기준(훈독하기 `read`·말씀 읽기 `study`)은 전환일(ENT-HD-040 `star_meditate_only`) 이하인 날만 센다.
  전환일 당일까지 세므로 지난 별·연속일·정성 일차가 줄지 않는다.
- 전환일 행이 없으면(마이그레이션 전·create_all 로 만든 테스트 DB) 옛 기준 그대로 모두 센다.
"""

from sqlalchemy import ColumnElement, and_, or_
from sqlmodel import col, select

from app.modules.hoondok.models import MissionLog
from app.modules.hoondok.rule_cutover_models import RuleCutoverRow

STAR_CUTOVER_KEY = "star_meditate_only"
STAR_KIND = "meditate"
LEGACY_STAR_KINDS = ("read", "study")


def star_condition() -> ColumnElement[bool]:
    """mission_logs 한 행이 별인지. 전환일은 같은 쿼리 안의 하위 질의로 읽는다."""
    since_on = (
        select(col(RuleCutoverRow.since_on)).where(col(RuleCutoverRow.key) == STAR_CUTOVER_KEY).scalar_subquery()
    )
    return or_(
        col(MissionLog.kind) == STAR_KIND,
        and_(
            col(MissionLog.kind).in_(LEGACY_STAR_KINDS),
            or_(since_on.is_(None), col(MissionLog.mission_date) <= since_on),
        ),
    )
