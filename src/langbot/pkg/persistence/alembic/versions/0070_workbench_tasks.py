"""Tasks employees work in on the workbench."""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = '0070_workbench_tasks'
down_revision = '0069_workbench_employee_accounts'
branch_labels = None
depends_on = None

TABLES = ('workbench_tasks',)
POLICY = 'langbot_workspace_isolation'


def upgrade() -> None:
    conn = op.get_bind()
    existing = set(sa.inspect(conn).get_table_names())
    if not {'workspaces', 'bots', 'bizsystem_employees'} <= existing:
        # Partial schemas in upgrade tests; create_all builds the tables with the rest.
        return
    if 'workbench_tasks' not in existing:
        op.create_table(
            'workbench_tasks',
            sa.Column('uuid', sa.String(36), primary_key=True),
            sa.Column(
                'workspace_uuid', sa.String(36), sa.ForeignKey('workspaces.uuid', ondelete='CASCADE'), nullable=False
            ),
            sa.Column('user_id', sa.String(255), nullable=False),
            sa.Column('bot_uuid', sa.String(255), nullable=False),
            sa.Column('title', sa.String(100), nullable=False, server_default=''),
            sa.Column('created_at', sa.DateTime, nullable=False, server_default=sa.func.now()),
            sa.Column('updated_at', sa.DateTime, nullable=False, server_default=sa.func.now()),
            sa.ForeignKeyConstraint(
                ['workspace_uuid', 'user_id'],
                ['bizsystem_employees.workspace_uuid', 'bizsystem_employees.user_id'],
                name='fk_workbench_tasks_employee',
                ondelete='CASCADE',
            ),
            sa.ForeignKeyConstraint(
                ['workspace_uuid', 'bot_uuid'],
                ['bots.workspace_uuid', 'bots.uuid'],
                name='fk_workbench_tasks_bot',
                ondelete='CASCADE',
            ),
        )
        op.create_index('ix_workbench_tasks_owner', 'workbench_tasks', ['workspace_uuid', 'user_id', 'updated_at'])
    _set_rls(True)


def downgrade() -> None:
    _set_rls(False)
    existing = set(sa.inspect(op.get_bind()).get_table_names())
    for table in reversed(TABLES):
        if table in existing:
            op.drop_table(table)


def _set_rls(enabled: bool) -> None:
    conn = op.get_bind()
    if conn.dialect.name != 'postgresql':
        return
    existing = set(sa.inspect(conn).get_table_names())
    for table in TABLES:
        if table not in existing:
            continue
        if enabled:
            op.execute(sa.text(f'ALTER TABLE {table} ENABLE ROW LEVEL SECURITY'))
            op.execute(sa.text(f'ALTER TABLE {table} FORCE ROW LEVEL SECURITY'))
            op.execute(sa.text(f'DROP POLICY IF EXISTS {POLICY} ON {table}'))
            op.execute(
                sa.text(
                    f'CREATE POLICY {POLICY} ON {table} AS PERMISSIVE FOR ALL TO PUBLIC '
                    "USING (workspace_uuid::text = NULLIF(current_setting('langbot.workspace_uuid', true), '')) "
                    "WITH CHECK (workspace_uuid::text = NULLIF(current_setting('langbot.workspace_uuid', true), ''))"
                )
            )
        else:
            op.execute(sa.text(f'DROP POLICY IF EXISTS {POLICY} ON {table}'))
            op.execute(sa.text(f'ALTER TABLE {table} NO FORCE ROW LEVEL SECURITY'))
            op.execute(sa.text(f'ALTER TABLE {table} DISABLE ROW LEVEL SECURITY'))
