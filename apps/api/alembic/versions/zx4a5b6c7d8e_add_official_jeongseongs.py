"""add 공식 정성 — official_jeongseongs (ENT-HD-038) + 정성 기간 종류별 진행 1건 + 편성 주제

Revision ID: zx4a5b6c7d8e
Revises: zw3f4a5b6c7d

공식 정성 표를 만들고 jeongseong_periods.official_id(nullable FK)로 참여를 잇는다. 사람당 진행 중 1건 제약을
개인(official_id IS NULL)·공식(IS NOT NULL) 두 부분 unique 로 나눈다(DEC-PWA-038). AI 훈독 편성표에
주제(topic, 책갈피 주제 태그 하나)를 더한다(QD). 기존 행은 바꾸지 않는다.
downgrade 는 진행 중인 공식 참여 행을 abandoned 로 돌린 뒤(옛 단일 unique 를 다시 만들 수 있게) 표·칼럼을 지운다.
"""

import sqlalchemy as sa
from alembic import op

revision = "zx4a5b6c7d8e"
down_revision = "zw3f4a5b6c7d"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "official_jeongseongs",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("name", sa.String(length=40), nullable=False),
        sa.Column("intro", sa.String(length=80), nullable=False),
        sa.Column("started_on", sa.Date(), nullable=False),
        sa.Column("duration_days", sa.Integer(), nullable=False),
        sa.Column("notice_url", sa.String(length=500), nullable=True),
        sa.Column("created_by", sa.Uuid(), sa.ForeignKey("admin_users.id"), nullable=True),
        sa.Column("updated_by", sa.Uuid(), sa.ForeignKey("admin_users.id"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index(op.f("ix_official_jeongseongs_started_on"), "official_jeongseongs", ["started_on"], unique=False)

    op.add_column(
        "jeongseong_periods",
        sa.Column("official_id", sa.Uuid(), sa.ForeignKey("official_jeongseongs.id"), nullable=True),
    )
    op.create_index(op.f("ix_jeongseong_periods_official_id"), "jeongseong_periods", ["official_id"], unique=False)
    # 진행 중 1건 제약을 종류별로 나눈다 — 기존 행은 모두 개인(official_id NULL)이라 그대로 맞는다.
    op.drop_index("uq_jeongseong_periods_user_active", table_name="jeongseong_periods")
    op.create_index(
        "uq_jeongseong_periods_user_active",
        "jeongseong_periods",
        ["user_id"],
        unique=True,
        postgresql_where=sa.text("status = 'active' AND official_id IS NULL"),
    )
    op.create_index(
        "uq_jeongseong_periods_user_official_active",
        "jeongseong_periods",
        ["user_id"],
        unique=True,
        postgresql_where=sa.text("status = 'active' AND official_id IS NOT NULL"),
    )

    op.add_column("hoondok_ai_daily_schedule", sa.Column("topic", sa.String(length=20), nullable=True))


def downgrade() -> None:
    op.drop_column("hoondok_ai_daily_schedule", "topic")

    periods = sa.table(
        "jeongseong_periods",
        sa.column("status", sa.String()),
        sa.column("official_id", sa.Uuid()),
    )
    op.execute(
        periods.update()
        .where(periods.c.status == "active", periods.c.official_id.isnot(None))
        .values(status="abandoned")
    )
    op.drop_index("uq_jeongseong_periods_user_official_active", table_name="jeongseong_periods")
    op.drop_index("uq_jeongseong_periods_user_active", table_name="jeongseong_periods")
    op.create_index(
        "uq_jeongseong_periods_user_active",
        "jeongseong_periods",
        ["user_id"],
        unique=True,
        postgresql_where=sa.text("status = 'active'"),
    )
    op.drop_index(op.f("ix_jeongseong_periods_official_id"), table_name="jeongseong_periods")
    op.drop_column("jeongseong_periods", "official_id")
    op.drop_index(op.f("ix_official_jeongseongs_started_on"), table_name="official_jeongseongs")
    op.drop_table("official_jeongseongs")
