"""On SQLite, undoing 0073 keeps the employees' account key as 0069 made it."""

import importlib
from unittest.mock import patch

import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations

VERSIONS = 'langbot.pkg.persistence.alembic.versions.'
EMPLOYEES = 'bizsystem_employees'
DEPARTMENTS = '0073_bizsystem_departments'


def _migrate(conn, name: str, step: str) -> None:
    migration = importlib.import_module(VERSIONS + name)
    with patch.object(migration, 'op', Operations(MigrationContext.configure(conn))):
        getattr(migration, step)()


def _keys(conn) -> dict[str, tuple[str, str]]:
    """Each foreign key column of the employees, with the table it refers to and its ON DELETE."""
    # PRAGMA foreign_key_list rows: id, seq, table, from, to, on_update, on_delete, match.
    return {row[3]: (row[2], row[6]) for row in conn.exec_driver_sql(f'PRAGMA foreign_key_list({EMPLOYEES})')}


def test_the_sqlite_downgrade_keeps_the_account_key_and_its_set_null(tmp_path):
    engine = sa.create_engine(f'sqlite:///{tmp_path / "langbot.db"}')
    metadata = sa.MetaData()
    sa.Table('workspaces', metadata, sa.Column('uuid', sa.String(36), primary_key=True))
    sa.Table('users', metadata, sa.Column('uuid', sa.String(36), primary_key=True))
    sa.Table(
        'bots',
        metadata,
        sa.Column('uuid', sa.String(255), primary_key=True),
        sa.Column('workspace_uuid', sa.String(36), nullable=False),
        sa.UniqueConstraint('workspace_uuid', 'uuid'),
    )
    metadata.create_all(engine)

    with engine.begin() as conn:
        _migrate(conn, '0067_bizsystem_employees', 'upgrade')
        _migrate(conn, '0069_workbench_employee_accounts', 'upgrade')
        _migrate(conn, DEPARTMENTS, 'upgrade')
        assert _keys(conn) == {
            'workspace_uuid': ('workspaces', 'CASCADE'),
            'account_uuid': ('users', 'SET NULL'),
            'department_id': ('bizsystem_departments', 'SET NULL'),
        }

        _migrate(conn, DEPARTMENTS, 'downgrade')
        assert _keys(conn) == {
            'workspace_uuid': ('workspaces', 'CASCADE'),
            'account_uuid': ('users', 'SET NULL'),
        }
        inspector = sa.inspect(conn)
        assert 'fk_bizsystem_employees_account' in {key['name'] for key in inspector.get_foreign_keys(EMPLOYEES)}
        assert 'uq_bizsystem_employee_account' in {index['name'] for index in inspector.get_indexes(EMPLOYEES)}
        assert not {'bizsystem_departments', 'bizsystem_department_bots'} & set(inspector.get_table_names())

        _migrate(conn, DEPARTMENTS, 'upgrade')
        assert _keys(conn) == {
            'workspace_uuid': ('workspaces', 'CASCADE'),
            'account_uuid': ('users', 'SET NULL'),
            'department_id': ('bizsystem_departments', 'SET NULL'),
        }
