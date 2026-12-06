"""Business system employees' accounts for the employee workbench."""

from __future__ import annotations

from contextlib import contextmanager

import sqlalchemy as sa
from alembic import op

revision = '0069_workbench_employee_accounts'
down_revision = '0068_bizsystem_assistants'
branch_labels = None
depends_on = None

TABLE = 'bizsystem_employees'
COLUMN = 'account_uuid'
FOREIGN_KEY = 'fk_bizsystem_employees_account'
INDEX = 'uq_bizsystem_employee_account'


def upgrade() -> None:
    conn = op.get_bind()
    if not {TABLE, 'users'} <= set(sa.inspect(conn).get_table_names()):
        # Partial schemas in upgrade tests; create_all builds the column with the rest.
        return
    if COLUMN not in {column['name'] for column in sa.inspect(conn).get_columns(TABLE)}:
        if conn.dialect.name == 'sqlite':
            # Not batch mode: recreating the table drops the old one, and with foreign keys on
            # SQLite cascades that drop to the employees' bot assignments and assistants.
            op.execute(
                f'ALTER TABLE {TABLE} ADD COLUMN {COLUMN} VARCHAR(36) '
                f'CONSTRAINT {FOREIGN_KEY} REFERENCES users (uuid) ON DELETE SET NULL'
            )
        else:
            op.add_column(TABLE, sa.Column(COLUMN, sa.String(36), nullable=True))
            op.create_foreign_key(FOREIGN_KEY, TABLE, 'users', [COLUMN], ['uuid'], ondelete='SET NULL')
    if INDEX not in {index['name'] for index in sa.inspect(conn).get_indexes(TABLE)}:
        op.create_index(INDEX, TABLE, [COLUMN], unique=True)


@contextmanager
def _sqlite_foreign_keys_off(conn):
    """Recreating the table must not cascade its drop to the employees' assignments and assistants."""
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
    if TABLE not in sa.inspect(conn).get_table_names():
        return
    if INDEX in {index['name'] for index in sa.inspect(conn).get_indexes(TABLE)}:
        op.drop_index(INDEX, table_name=TABLE)
    if COLUMN not in {column['name'] for column in sa.inspect(conn).get_columns(TABLE)}:
        return
    if conn.dialect.name == 'sqlite':
        # SQLite cannot drop a column its foreign key uses, so the table is recreated without it.
        with _sqlite_foreign_keys_off(conn), op.batch_alter_table(TABLE) as batch:
            batch.drop_column(COLUMN)
    else:
        op.drop_column(TABLE, COLUMN)
