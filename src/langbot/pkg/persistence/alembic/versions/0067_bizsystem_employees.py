"""Business system employees and the bots assigned to them."""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = '0067_bizsystem_employees'
down_revision = '0066_workflow_last_wait'
branch_labels = None
depends_on = None

TABLES = ('bizsystem_employees', 'bizsystem_employee_bots')
POLICY = 'langbot_workspace_isolation'


def _workspace_fk():
    return sa.Column(
        'workspace_uuid', sa.String(36), sa.ForeignKey('workspaces.uuid', ondelete='CASCADE'), nullable=False
    )


def upgrade() -> None:
    conn = op.get_bind()
    existing = set(sa.inspect(conn).get_table_names())
    if not {'workspaces', 'bots'} <= existing:
        # Partial schemas in upgrade tests; create_all builds the tables with the rest.
        return
    if 'bizsystem_employees' not in existing:
        op.create_table(
            'bizsystem_employees',
            sa.Column('id', sa.Integer, primary_key=True, autoincrement=True),
            _workspace_fk(),
            sa.Column('user_id', sa.String(255), nullable=False),
            sa.Column('user_name', sa.String(255), nullable=False, server_default=''),
            sa.Column('first_seen_at', sa.DateTime, nullable=False, server_default=sa.func.now()),
            sa.Column('last_seen_at', sa.DateTime, nullable=False, server_default=sa.func.now()),
            sa.UniqueConstraint('workspace_uuid', 'user_id', name='uq_bizsystem_employee'),
        )
    if 'bizsystem_employee_bots' not in existing:
        op.create_table(
            'bizsystem_employee_bots',
            sa.Column('id', sa.Integer, primary_key=True, autoincrement=True),
            _workspace_fk(),
            sa.Column('user_id', sa.String(255), nullable=False),
            sa.Column('bot_uuid', sa.String(255), nullable=False),
            sa.Column('created_at', sa.DateTime, nullable=False, server_default=sa.func.now()),
            sa.UniqueConstraint('workspace_uuid', 'user_id', 'bot_uuid', name='uq_bizsystem_employee_bot'),
            sa.ForeignKeyConstraint(
                ['workspace_uuid', 'user_id'],
                ['bizsystem_employees.workspace_uuid', 'bizsystem_employees.user_id'],
                name='fk_bizsystem_employee_bots_employee',
                ondelete='CASCADE',
            ),
            sa.ForeignKeyConstraint(
                ['workspace_uuid', 'bot_uuid'],
                ['bots.workspace_uuid', 'bots.uuid'],
                name='fk_bizsystem_employee_bots_bot',
                ondelete='CASCADE',
            ),
        )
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
