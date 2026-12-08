"""0074 turns individual and department assignments into employee roles without changing anyone's bots."""

import importlib
from unittest.mock import patch

import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations

from langbot.pkg.entity.persistence import bizsystem
from langbot.pkg.entity.persistence import bot as _bot  # noqa: F401 - The tables the new keys refer to.
from langbot.pkg.entity.persistence import workspace as _workspace  # noqa: F401
from langbot.pkg.persistence.databases.sqlite import _enable_foreign_keys

VERSIONS = 'langbot.pkg.persistence.alembic.versions.'
ROLES = '0074_bizsystem_roles'
NEW_TABLES = ('bizsystem_roles', 'bizsystem_employee_roles', 'bizsystem_role_bots')
OLD_TABLES = ('bizsystem_employee_bots', 'bizsystem_department_bots')

# Made-up Workspaces, bots and employees.
W1 = 'workspace-1'
W2 = 'workspace-2'
BOTS = {
    (W1, 'bot-qc'): '质检助手',
    (W1, 'bot-buy'): '采购助手',
    (W1, 'bot-eq'): '设备助手',
    (W1, 'bot-plan'): '排产助手',
    (W2, 'bot-qc2'): '质检助手',
}


def _migrate(conn, name: str, step: str) -> None:
    migration = importlib.import_module(VERSIONS + name)
    with patch.object(migration, 'op', Operations(MigrationContext.configure(conn))):
        getattr(migration, step)()


def _engine(tmp_path):
    engine = sa.create_engine(f'sqlite:///{tmp_path / "langbot.db"}')
    sa.event.listen(engine, 'connect', _enable_foreign_keys)
    metadata = sa.MetaData()
    sa.Table('workspaces', metadata, sa.Column('uuid', sa.String(36), primary_key=True))
    sa.Table('users', metadata, sa.Column('uuid', sa.String(36), primary_key=True))
    sa.Table(
        'bots',
        metadata,
        sa.Column('uuid', sa.String(255), primary_key=True),
        sa.Column('workspace_uuid', sa.String(36), nullable=False),
        sa.Column('name', sa.String(255), nullable=False),
        sa.UniqueConstraint('workspace_uuid', 'uuid'),
    )
    metadata.create_all(engine)
    return engine


def _insert(conn, table: str, *rows: dict) -> None:
    conn.execute(sa.table(table, *(sa.column(key) for key in rows[0])).insert(), list(rows))


def _seed(conn) -> None:
    """Departments with and without bots, overlapping and identical individual grants, two Workspaces."""
    _insert(conn, 'workspaces', {'uuid': W1}, {'uuid': W2})
    _insert(conn, 'bots', *({'workspace_uuid': w, 'uuid': u, 'name': n} for (w, u), n in BOTS.items()))
    _insert(
        conn,
        'bizsystem_departments',
        {'id': 1, 'workspace_uuid': W1, 'name': '质量部'},
        {'id': 2, 'workspace_uuid': W1, 'name': '采购部'},
        {'id': 3, 'workspace_uuid': W1, 'name': '设备部'},
        # Named like the role generated for the bot 设备助手, which therefore gets a suffix.
        {'id': 4, 'workspace_uuid': W1, 'name': '设备助手'},
        {'id': 5, 'workspace_uuid': W2, 'name': '质量部'},
    )
    _insert(
        conn,
        'bizsystem_department_bots',
        {'workspace_uuid': W1, 'department_id': 1, 'bot_uuid': 'bot-qc'},
        {'workspace_uuid': W1, 'department_id': 1, 'bot_uuid': 'bot-buy'},
        # A department with bots and no members still becomes a role.
        {'workspace_uuid': W1, 'department_id': 3, 'bot_uuid': 'bot-eq'},
        {'workspace_uuid': W1, 'department_id': 4, 'bot_uuid': 'bot-plan'},
        {'workspace_uuid': W2, 'department_id': 5, 'bot_uuid': 'bot-qc2'},
    )
    employees = [
        (W1, 'e1', 1),  # Individually assigned a bot the department already gives.
        (W1, 'e2', 1),  # Department bots plus one more of their own.
        (W1, 'e3', 2),  # In a department without bots; same own bot as e2.
        (W1, 'e4', None),  # Two own bots, no department.
        (W1, 'e5', None),  # Nothing at all.
        (W1, 'e6', 4),
        (W2, 'e1', None),  # Same user ID in another Workspace.
        (W2, 'e2', 5),
    ]
    _insert(
        conn,
        'bizsystem_employees',
        *({'workspace_uuid': w, 'user_id': u, 'user_name': u, 'department_id': d} for w, u, d in employees),
    )
    _insert(
        conn,
        'bizsystem_employee_bots',
        {'workspace_uuid': W1, 'user_id': 'e1', 'bot_uuid': 'bot-qc'},
        {'workspace_uuid': W1, 'user_id': 'e2', 'bot_uuid': 'bot-qc'},
        {'workspace_uuid': W1, 'user_id': 'e2', 'bot_uuid': 'bot-eq'},
        {'workspace_uuid': W1, 'user_id': 'e3', 'bot_uuid': 'bot-eq'},
        {'workspace_uuid': W1, 'user_id': 'e4', 'bot_uuid': 'bot-buy'},
        {'workspace_uuid': W1, 'user_id': 'e4', 'bot_uuid': 'bot-plan'},
        {'workspace_uuid': W2, 'user_id': 'e1', 'bot_uuid': 'bot-qc2'},
    )


def _old_access(conn) -> dict[tuple[str, str], set[str]]:
    """Each employee's bots as the pre-0074 reader saw them: own assignments and their department's."""
    rows = conn.exec_driver_sql(
        'SELECT workspace_uuid, user_id, bot_uuid FROM bizsystem_employee_bots '
        'UNION SELECT e.workspace_uuid, e.user_id, d.bot_uuid FROM bizsystem_department_bots d '
        'JOIN bizsystem_employees e ON e.workspace_uuid = d.workspace_uuid AND e.department_id = d.department_id'
    )
    return _by_employee(conn, rows)


def _role_access(conn) -> dict[tuple[str, str], set[str]]:
    rows = conn.exec_driver_sql(
        'SELECT er.workspace_uuid, er.user_id, rb.bot_uuid FROM bizsystem_employee_roles er '
        'JOIN bizsystem_role_bots rb ON rb.workspace_uuid = er.workspace_uuid AND rb.role_id = er.role_id'
    )
    return _by_employee(conn, rows)


def _by_employee(conn, rows) -> dict[tuple[str, str], set[str]]:
    access = {row: set() for row in conn.exec_driver_sql('SELECT workspace_uuid, user_id FROM bizsystem_employees')}
    for workspace, user_id, bot in rows:
        access[(workspace, user_id)].add(bot)
    return access


def _roles(conn) -> dict[tuple[str, str], tuple[set[str], set[str]]]:
    """(Workspace, role name) -> (member user IDs, bot UUIDs)."""
    roles = {
        role_id: (workspace, name)
        for role_id, workspace, name in conn.exec_driver_sql('SELECT id, workspace_uuid, name FROM bizsystem_roles')
    }
    result = {key: (set(), set()) for key in roles.values()}
    for role_id, user_id in conn.exec_driver_sql('SELECT role_id, user_id FROM bizsystem_employee_roles'):
        result[roles[role_id]][0].add(user_id)
    for role_id, bot in conn.exec_driver_sql('SELECT role_id, bot_uuid FROM bizsystem_role_bots'):
        result[roles[role_id]][1].add(bot)
    return result


def test_roles_take_over_every_assignment_and_back(tmp_path):
    engine = _engine(tmp_path)
    with engine.begin() as conn:
        for name in ('0067_bizsystem_employees', '0069_workbench_employee_accounts', '0073_bizsystem_departments'):
            _migrate(conn, name, 'upgrade')
        _seed(conn)
        before = _old_access(conn)
        # create_all runs before Alembic, so Core has made the new tables already.
        metadata = bizsystem.BizSystemRole.metadata
        metadata.create_all(conn, tables=[metadata.tables[table] for table in NEW_TABLES])

        _migrate(conn, ROLES, 'upgrade')

        tables = set(sa.inspect(conn).get_table_names())
        assert not set(OLD_TABLES) & tables
        assert _role_access(conn) == before
        assert _roles(conn) == {
            (W1, '质量部'): ({'e1', 'e2'}, {'bot-qc', 'bot-buy'}),
            (W1, '设备部'): (set(), {'bot-eq'}),
            (W1, '设备助手'): ({'e6'}, {'bot-plan'}),
            (W1, '设备助手 (2)'): ({'e2', 'e3'}, {'bot-eq'}),
            (W1, ' + '.join(sorted(['采购助手', '排产助手']))): ({'e4'}, {'bot-buy', 'bot-plan'}),
            (W2, '质量部'): ({'e2'}, {'bot-qc2'}),
            (W2, '质检助手'): ({'e1'}, {'bot-qc2'}),
        }

        _migrate(conn, ROLES, 'downgrade')

        tables = set(sa.inspect(conn).get_table_names())
        assert not set(NEW_TABLES) & tables
        assert conn.exec_driver_sql('SELECT COUNT(*) FROM bizsystem_department_bots').scalar() == 0
        assert _old_access(conn) == before

        _migrate(conn, ROLES, 'upgrade')

        # This time the migration created the tables; a deleted role ID is not reused either.
        roles_sql = conn.exec_driver_sql("SELECT sql FROM sqlite_master WHERE name = 'bizsystem_roles'").scalar()
        assert 'AUTOINCREMENT' in roles_sql
        assert _role_access(conn) == before
        # Departments grant nothing any more, so every role is now named after its bots.
        assert set(_roles(conn)) == {
            (W2, '质检助手'),
            (W1, '设备助手'),
            (W1, '排产助手'),
            (W1, ' + '.join(sorted(['质检助手', '采购助手']))),
            (W1, ' + '.join(sorted(['质检助手', '采购助手', '设备助手']))),
            (W1, ' + '.join(sorted(['采购助手', '排产助手']))),
        }

    with engine.connect() as conn:
        assert conn.exec_driver_sql('PRAGMA foreign_key_check').all() == []


def test_a_generated_role_name_is_cut_to_the_column_and_kept_unique():
    migration = importlib.import_module(VERSIONS + ROLES)
    base = '数字员工' * 30
    first = migration._unique_name(base, {})
    second = migration._unique_name(base, {first: None})
    assert (len(first), first[-1]) == (100, '…')
    assert (len(second), second[-4:]) == (100, ' (2)')
    assert migration._unique_name('质检助手', {}) == '质检助手'
