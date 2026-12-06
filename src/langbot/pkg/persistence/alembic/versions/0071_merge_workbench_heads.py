"""Merge the workbench migrations with upstream's remove-think migration.

Revision ID: 0071_merge_workbench_heads
Revises: 0070_workbench_tasks, 0067_remove_think_runner_only
Create Date: 2026-12-07
"""

# revision identifiers, used by Alembic.
revision = '0071_merge_workbench_heads'
down_revision = ('0070_workbench_tasks', '0067_remove_think_runner_only')
branch_labels = None
depends_on = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
