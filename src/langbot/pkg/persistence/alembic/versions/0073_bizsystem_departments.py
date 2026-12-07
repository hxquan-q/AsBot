"""Departments of business system employees, and the bots assigned to a whole department."""

from __future__ import annotations

from contextlib import contextmanager

import sqlalchemy as sa
from alembic import op

revision = '0073_bizsystem_departments'
down_revision = '0072_workbench_task_marks'
branch_labels = None
depends_on = None

TABLES = ('bizsystem_departments', 'bizsystem_department_bots')
POLICY = 'langbot_workspace_isolation'
EMPLOYEES = 'bizsystem_employees'
COLUMN = 'department_id'
FOREIGN_KEY = 'fk_bizsystem_employees_department'


def _workspace_fk():
    return sa.Column(
        'workspace_uuid', sa.String(36), sa.ForeignKey('workspaces.uuid', ondelete='CASCADE'), nullable=False
    )


def upgrade() -> None:
    conn = op.get_bind()
    existing = set(sa.inspect(conn).get_table_names())
    if not {'workspaces', 'bots', EMPLOYEES} <= existing:
        # Partial schemas in upgrade tests; create_all builds the tables with the rest.
        return
    if 'bizsystem_departments' not in existing:
        op.create_table(
            'bizsystem_departments',
            sa.Column('id', sa.Integer, primary_key=True, autoincrement=True),
            _workspace_fk(),
            sa.Column('name', sa.String(100), nullable=False),
            sa.Column('created_at', sa.DateTime, nullable=False, server_default=sa.func.now()),
            sa.UniqueConstraint('workspace_uuid', 'name', name='uq_bizsystem_department'),
        )
    if 'bizsystem_department_bots' not in existing:
        op.create_table(
            'bizsystem_department_bots',
            sa.Column('id', sa.Integer, primary_key=True, autoincrement=True),
            _workspace_fk(),
            sa.Column(
                'department_id',
                sa.Integer,
                sa.ForeignKey('bizsystem_departments.id', ondelete='CASCADE'),
                nullable=False,
            ),
            sa.Column('bot_uuid', sa.String(255), nullable=False),
            sa.Column('created_at', sa.DateTime, nullable=False, server_default=sa.func.now()),
            sa.UniqueConstraint('department_id', 'bot_uuid', name='uq_bizsystem_department_bot'),
            sa.ForeignKeyConstraint(
                ['workspace_uuid', 'bot_uuid'],
                ['bots.workspace_uuid', 'bots.uuid'],
                name='fk_bizsystem_department_bots_bot',
                ondelete='CASCADE',
            ),
        )
    if COLUMN not in {column['name'] for column in sa.inspect(conn).get_columns(EMPLOYEES)}:
        if conn.dialect.name == 'sqlite':
            # Not batch mode: recreating the table drops the old one, and with foreign keys on
            # SQLite cascades that drop to the employees' bot assignments, assistants and tasks.
            op.execute(
                f'ALTER TABLE {EMPLOYEES} ADD COLUMN {COLUMN} INTEGER '
                f'CONSTRAINT {FOREIGN_KEY} REFERENCES bizsystem_departments (id) ON DELETE SET NULL'
            )
        else:
            op.add_column(EMPLOYEES, sa.Column(COLUMN, sa.Integer, nullable=True))
            op.create_foreign_key(
                FOREIGN_KEY, EMPLOYEES, 'bizsystem_departments', [COLUMN], ['id'], ondelete='SET NULL'
            )
    _set_rls(True)


@contextmanager
def _sqlite_foreign_keys_off(conn):
    """Recreating the table must not cascade its drop to the employees' assignments, assistants and tasks."""
    enabled = conn.dialect.name == 'sqlite' and conn.exec_driver_sql('PRAGMA foreign_keys').scalar()
    if enabled:
        with op.get_context().autocommit_block():
            conn.exec_driver_sql('PRAGMA foreign_keys=OFF')
    try:
        yield
    finally:
        if enabled:
            with op.get_context().autocommit_block():
                conn.exec_driver_sql('PRAGMA foreign_keys=ON')


def downgrade() -> None:
    conn = op.get_bind()
    existing = set(sa.inspect(conn).get_table_names())
    if EMPLOYEES in existing and COLUMN in {column['name'] for column in sa.inspect(conn).get_columns(EMPLOYEES)}:
        if conn.dialect.name == 'sqlite':
            # SQLite cannot drop a column its foreign key uses, so the table is recreated without it.
            # Reflection drops the name and ON DELETE of the account key, which 0069 added inline,
            # so the recreated table gets them from here.
            account = sa.Column(
                'account_uuid',
                sa.String(36),
                sa.ForeignKey('users.uuid', ondelete='SET NULL', name='fk_bizsystem_employees_account'),
                nullable=True,
            )
            with (
                _sqlite_foreign_keys_off(conn),
                op.batch_alter_table(EMPLOYEES, reflect_args=[account]) as batch,
            ):
                batch.drop_column(COLUMN)
        else:
            op.drop_constraint(FOREIGN_KEY, EMPLOYEES, type_='foreignkey')
            op.drop_column(EMPLOYEES, COLUMN)
    _set_rls(False)
    existing = set(sa.inspect(conn).get_table_names())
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
