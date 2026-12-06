"""Pin and read marks of workbench tasks."""

import sqlalchemy as sa
from alembic import op

revision = '0072_workbench_task_marks'
down_revision = '0071_merge_workbench_heads'
branch_labels = None
depends_on = None

COLUMNS = ('pinned_at', 'read_at')


def _columns():
    inspector = sa.inspect(op.get_bind())
    if inspector.has_table('workbench_tasks'):
        return {column['name'] for column in inspector.get_columns('workbench_tasks')}
    return set()


def upgrade():
    columns = _columns()
    if not columns:
        return
    for name in COLUMNS:
        if name not in columns:
            op.add_column('workbench_tasks', sa.Column(name, sa.DateTime, nullable=True))


def downgrade():
    columns = _columns()
    for name in reversed(COLUMNS):
        if name in columns:
            op.drop_column('workbench_tasks', name)
