"""규칙 전환일 — ENT-HD-040 hoondok_rule_cutovers.

규칙이 바뀐 날을 키마다 한 행으로 둔다. 그날까지는 옛 규칙도 함께 적용해 지난 기록이 줄지 않게 한다.
행은 마이그레이션이 넣고 앱은 읽기만 한다.
"""

from datetime import date

from sqlalchemy import Column, String
from sqlmodel import Field, SQLModel


class RuleCutoverRow(SQLModel, table=True):
    """ENT-HD-040 키 하나에 전환일 하나."""

    __tablename__ = "hoondok_rule_cutovers"  # pyright: ignore[reportAssignmentType]

    key: str = Field(sa_column=Column(String(64), primary_key=True))
    since_on: date  # 전환일(서비스 하루, KST 05시 기준). 이날까지는 옛 규칙도 센다
