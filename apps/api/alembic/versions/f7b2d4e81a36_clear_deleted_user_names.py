"""이미 삭제한 계정에 남은 이름을 비운다.

Revision ID: f7b2d4e81a36
Revises: d8f3b61c2a95

앞으로 삭제하는 계정은 IdentityService.delete_account 가 이름을 함께 비운다.
"""

from alembic import op

revision = "f7b2d4e81a36"
down_revision = "d8f3b61c2a95"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("UPDATE users SET display_name = '' WHERE deleted_at IS NOT NULL AND display_name <> ''")


def downgrade() -> None:
    # 지운 이름은 되돌릴 수 없다
    pass
