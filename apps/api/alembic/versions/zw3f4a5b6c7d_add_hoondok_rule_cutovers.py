"""add 규칙 전환일 — hoondok_rule_cutovers (ENT-HD-040) + 별 기준 전환일

Revision ID: zw3f4a5b6c7d
Revises: zv2e3f4a5b6c

별 기준을 "새김 + 기도로 마친 네 단계 훈독"(meditate)만으로 바꾼다(D4). 이 마이그레이션을 실행한 날(KST 서비스 하루)을
star_meditate_only 의 전환일로 적는다. 그날까지의 훈독하기(read)·말씀 읽기(study) 기록은 계속 별로 센다.
기록(mission_logs)은 바꾸거나 지우지 않는다. downgrade 는 표만 지운다(앱은 행이 없으면 옛 기준으로 센다).
"""

from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import sqlalchemy as sa
from alembic import op

revision = "zw3f4a5b6c7d"
down_revision = "zv2e3f4a5b6c"
branch_labels = None
depends_on = None

KST = ZoneInfo("Asia/Seoul")
DAY_START_HOUR = 5  # app.core.common.clock 과 같은 값 — 마이그레이션은 앱 코드를 import 하지 않는다
STAR_CUTOVER_KEY = "star_meditate_only"  # app.modules.hoondok.practice.stars 와 같은 값


def upgrade() -> None:
    cutovers = op.create_table(
        "hoondok_rule_cutovers",
        sa.Column("key", sa.String(length=64), primary_key=True),
        sa.Column("since_on", sa.Date(), nullable=False),
    )
    now = datetime.now(timezone.utc)
    today = (now.astimezone(KST) - timedelta(hours=DAY_START_HOUR)).date()
    op.bulk_insert(cutovers, [{"key": STAR_CUTOVER_KEY, "since_on": today}])


def downgrade() -> None:
    op.drop_table("hoondok_rule_cutovers")
