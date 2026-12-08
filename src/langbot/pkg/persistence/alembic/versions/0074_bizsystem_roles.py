"""Employee roles grant digital employees; individual and department assignments become roles.

Upgrade keeps every employee's usable bots: each department that has bots becomes a role of the
same name holding its members and its bots, and the individual assignments a department role does
not already cover become one generated role per identical set of bots, named after the bots.
Downgrade expands the roles back into individual assignments; department assignments stay empty.
"""

from __future__ import annotations

import collections

import sqlalchemy as sa
from alembic import op

revision = '0074_bizsystem_roles'
down_revision = '0073_bizsystem_departments'
branch_labels = None
depends_on = None

TABLES = ('bizsystem_roles', 'bizsystem_employee_roles', 'bizsystem_role_bots')
OLD_TABLES = ('bizsystem_employee_bots', 'bizsystem_department_bots')
POLICY = 'langbot_workspace_isolation'
EMPLOYEES = 'bizsystem_employees'
# Tables whose rows the data steps read or write and whose RLS stays after the migration.
KEPT_TABLES = ('bots', EMPLOYEES, 'bizsystem_departments')
MAX_NAME_LENGTH = 100
NAME_SEPARATOR = ' + '

_roles = sa.table('bizsystem_roles', sa.column('id'), sa.column('workspace_uuid'), sa.column('name'))
_employee_roles = sa.table(
    'bizsystem_employee_roles', sa.column('workspace_uuid'), sa.column('user_id'), sa.column('role_id')
)
_role_bots = sa.table('bizsystem_role_bots', sa.column('workspace_uuid'), sa.column('role_id'), sa.column('bot_uuid'))
_employee_bots = sa.table(
    'bizsystem_employee_bots', sa.column('workspace_uuid'), sa.column('user_id'), sa.column('bot_uuid')
)
_department_bots = sa.table(
    'bizsystem_department_bots', sa.column('workspace_uuid'), sa.column('department_id'), sa.column('bot_uuid')
)
_departments = sa.table('bizsystem_departments', sa.column('id'), sa.column('name'))
_employees = sa.table(EMPLOYEES, sa.column('workspace_uuid'), sa.column('user_id'), sa.column('department_id'))
_bots = sa.table('bots', sa.column('workspace_uuid'), sa.column('uuid'), sa.column('name'))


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
    # create_all runs before Alembic, so the new tables may exist already.
    if 'bizsystem_roles' not in existing:
        op.create_table(
            'bizsystem_roles',
            sa.Column('id', sa.Integer, primary_key=True, autoincrement=True),
            _workspace_fk(),
            sa.Column('name', sa.String(MAX_NAME_LENGTH), nullable=False),
            sa.Column('created_at', sa.DateTime, nullable=False, server_default=sa.func.now()),
            sa.UniqueConstraint('workspace_uuid', 'name', name='uq_bizsystem_role'),
            sa.UniqueConstraint('workspace_uuid', 'id', name='uq_bizsystem_role_workspace'),
            sqlite_autoincrement=True,
        )
    if 'bizsystem_employee_roles' not in existing:
        op.create_table(
            'bizsystem_employee_roles',
            sa.Column('id', sa.Integer, primary_key=True, autoincrement=True),
            _workspace_fk(),
            sa.Column('user_id', sa.String(255), nullable=False),
            sa.Column('role_id', sa.Integer, nullable=False),
            sa.Column('created_at', sa.DateTime, nullable=False, server_default=sa.func.now()),
            sa.UniqueConstraint('workspace_uuid', 'user_id', 'role_id', name='uq_bizsystem_employee_role'),
            sa.ForeignKeyConstraint(
                ['workspace_uuid', 'user_id'],
                [f'{EMPLOYEES}.workspace_uuid', f'{EMPLOYEES}.user_id'],
                name='fk_bizsystem_employee_roles_employee',
                ondelete='CASCADE',
            ),
            sa.ForeignKeyConstraint(
                ['workspace_uuid', 'role_id'],
                ['bizsystem_roles.workspace_uuid', 'bizsystem_roles.id'],
                name='fk_bizsystem_employee_roles_role',
                ondelete='CASCADE',
            ),
        )
    if 'bizsystem_role_bots' not in existing:
        op.create_table(
            'bizsystem_role_bots',
            sa.Column('id', sa.Integer, primary_key=True, autoincrement=True),
            _workspace_fk(),
            sa.Column('role_id', sa.Integer, nullable=False),
            sa.Column('bot_uuid', sa.String(255), nullable=False),
            sa.Column('created_at', sa.DateTime, nullable=False, server_default=sa.func.now()),
            sa.UniqueConstraint('workspace_uuid', 'role_id', 'bot_uuid', name='uq_bizsystem_role_bot'),
            sa.ForeignKeyConstraint(
                ['workspace_uuid', 'role_id'],
                ['bizsystem_roles.workspace_uuid', 'bizsystem_roles.id'],
                name='fk_bizsystem_role_bots_role',
                ondelete='CASCADE',
            ),
            sa.ForeignKeyConstraint(
                ['workspace_uuid', 'bot_uuid'],
                ['bots.workspace_uuid', 'bots.uuid'],
                name='fk_bizsystem_role_bots_bot',
                ondelete='CASCADE',
            ),
        )

    forced = _suspend_forced_rls(conn)
    if set(OLD_TABLES) <= existing:
        _write_roles(conn, _role_plan(conn))
    for table in OLD_TABLES:
        if table in existing:
            op.drop_table(table)
    _restore_forced_rls(forced)
    _enable_rls(TABLES)


def downgrade() -> None:
    conn = op.get_bind()
    existing = set(sa.inspect(conn).get_table_names())
    if not {'workspaces', 'bots', EMPLOYEES} <= existing:
        return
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
                [f'{EMPLOYEES}.workspace_uuid', f'{EMPLOYEES}.user_id'],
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

    forced = _suspend_forced_rls(conn)
    if set(TABLES) <= existing:
        _expand_roles(conn)
    for table in reversed(TABLES):
        if table in existing:
            op.drop_table(table)
    _restore_forced_rls(forced)
    _enable_rls(OLD_TABLES)


# -- data ----------------------------------------------------------------------


def _role_plan(conn) -> dict[str, dict[str, tuple[set[str], set[str]]]]:
    """Per Workspace, each role to hold the old assignments by name: (member user IDs, bot UUIDs)."""
    department_names = dict(conn.execute(sa.select(_departments.c.id, _departments.c.name)).all())
    department_bots: dict[tuple[str, int], set[str]] = collections.defaultdict(set)
    for workspace, department, bot in conn.execute(
        sa.select(_department_bots.c.workspace_uuid, _department_bots.c.department_id, _department_bots.c.bot_uuid)
    ):
        department_bots[(workspace, department)].add(bot)

    # As the old reader did, an employee had their department's bots when both rows are of one Workspace.
    department_members: dict[tuple[str, int], set[str]] = collections.defaultdict(set)
    covered: dict[tuple[str, str], set[str]] = {}
    for workspace, user_id, department in conn.execute(
        sa.select(_employees.c.workspace_uuid, _employees.c.user_id, _employees.c.department_id)
    ):
        if (workspace, department) in department_bots:
            department_members[(workspace, department)].add(user_id)
            covered[(workspace, user_id)] = department_bots[(workspace, department)]

    individual: dict[tuple[str, str], set[str]] = collections.defaultdict(set)
    for workspace, user_id, bot in conn.execute(
        sa.select(_employee_bots.c.workspace_uuid, _employee_bots.c.user_id, _employee_bots.c.bot_uuid)
    ):
        if bot not in covered.get((workspace, user_id), ()):
            individual[(workspace, user_id)].add(bot)
    # Employees left with the identical set of bots share one role.
    sharing: dict[tuple[str, frozenset[str]], set[str]] = collections.defaultdict(set)
    for (workspace, user_id), bots in individual.items():
        sharing[(workspace, frozenset(bots))].add(user_id)

    bot_names = {
        (workspace, uuid): name
        for workspace, uuid, name in conn.execute(sa.select(_bots.c.workspace_uuid, _bots.c.uuid, _bots.c.name))
    }
    plan: dict[str, dict[str, tuple[set[str], set[str]]]] = collections.defaultdict(dict)
    for (workspace, department), bots in sorted(department_bots.items()):
        name = _unique_name(department_names[department], plan[workspace])
        plan[workspace][name] = (department_members[(workspace, department)], bots)
    generated = sorted(
        (
            (workspace, sorted(bot_names[(workspace, bot)] for bot in bots), bots, members)
            for (workspace, bots), members in sharing.items()
        ),
        key=lambda role: (role[0], role[1], sorted(role[2])),
    )
    for workspace, names, bots, members in generated:
        name = _unique_name(NAME_SEPARATOR.join(names), plan[workspace])
        plan[workspace][name] = (members, set(bots))
    return plan


def _unique_name(base: str, taken: dict[str, object]) -> str:
    """``base`` cut to the role name length, with ' (2)', ' (3)', ... while the Workspace has the name."""
    number = 1
    while True:
        suffix = '' if number == 1 else f' ({number})'
        limit = MAX_NAME_LENGTH - len(suffix)
        name = (base if len(base) <= limit else base[: limit - 1] + '…') + suffix
        if name not in taken:
            return name
        number += 1


def _write_roles(conn, plan: dict[str, dict[str, tuple[set[str], set[str]]]]) -> None:
    """Create the planned roles and their grants; what an earlier run already wrote is kept."""
    for workspace, roles in plan.items():
        for name, (members, bots) in roles.items():
            role = sa.and_(_roles.c.workspace_uuid == workspace, _roles.c.name == name)
            role_id = conn.execute(sa.select(_roles.c.id).where(role)).scalar()
            if role_id is None:
                conn.execute(sa.insert(_roles).values(workspace_uuid=workspace, name=name))
                role_id = conn.execute(sa.select(_roles.c.id).where(role)).scalar_one()
            held = set(
                conn.execute(
                    sa.select(_employee_roles.c.user_id).where(
                        _employee_roles.c.workspace_uuid == workspace, _employee_roles.c.role_id == role_id
                    )
                ).scalars()
            )
            if members - held:
                conn.execute(
                    sa.insert(_employee_roles),
                    [
                        {'workspace_uuid': workspace, 'user_id': user_id, 'role_id': role_id}
                        for user_id in sorted(members - held)
                    ],
                )
            granted = set(
                conn.execute(
                    sa.select(_role_bots.c.bot_uuid).where(
                        _role_bots.c.workspace_uuid == workspace, _role_bots.c.role_id == role_id
                    )
                ).scalars()
            )
            if bots - granted:
                conn.execute(
                    sa.insert(_role_bots),
                    [
                        {'workspace_uuid': workspace, 'role_id': role_id, 'bot_uuid': bot}
                        for bot in sorted(bots - granted)
                    ],
                )


def _expand_roles(conn) -> None:
    """Assign every employee individually the bots their roles grant."""
    granted = set(
        conn.execute(
            sa.select(_employee_roles.c.workspace_uuid, _employee_roles.c.user_id, _role_bots.c.bot_uuid).join(
                _role_bots,
                sa.and_(
                    _role_bots.c.workspace_uuid == _employee_roles.c.workspace_uuid,
                    _role_bots.c.role_id == _employee_roles.c.role_id,
                ),
            )
        ).all()
    )
    assigned = set(
        conn.execute(
            sa.select(_employee_bots.c.workspace_uuid, _employee_bots.c.user_id, _employee_bots.c.bot_uuid)
        ).all()
    )
    if granted - assigned:
        conn.execute(
            sa.insert(_employee_bots),
            [
                {'workspace_uuid': workspace, 'user_id': user_id, 'bot_uuid': bot}
                for workspace, user_id, bot in sorted(granted - assigned)
            ],
        )


# -- PostgreSQL row level security -----------------------------------------------


def _suspend_forced_rls(conn) -> list[str]:
    """Stop forcing RLS on the tables the data steps use; returns the kept ones to force again.

    The migrator owns the tables but has neither superuser nor BYPASSRLS, so forced RLS without a
    Workspace setting hides every row from it. A failure rolls the migration back, this with it.
    """
    if conn.dialect.name != 'postgresql':
        return []
    forced = (
        conn.execute(
            sa.text(
                'SELECT relname FROM pg_class WHERE relnamespace = current_schema()::regnamespace '
                'AND relname IN :tables AND relforcerowsecurity'
            ).bindparams(sa.bindparam('tables', expanding=True)),
            {'tables': (*KEPT_TABLES, *TABLES, *OLD_TABLES)},
        )
        .scalars()
        .all()
    )
    for table in forced:
        op.execute(sa.text(f'ALTER TABLE {table} NO FORCE ROW LEVEL SECURITY'))
    # The role and assignment tables are either dropped or get their RLS from _enable_rls.
    return [table for table in forced if table in KEPT_TABLES]


def _restore_forced_rls(tables: list[str]) -> None:
    for table in tables:
        op.execute(sa.text(f'ALTER TABLE {table} FORCE ROW LEVEL SECURITY'))


def _enable_rls(tables: tuple[str, ...]) -> None:
    """Isolate the tables per Workspace; dropping a table drops its policy with it."""
    conn = op.get_bind()
    if conn.dialect.name != 'postgresql':
        return
    existing = set(sa.inspect(conn).get_table_names())
    for table in tables:
        if table not in existing:
            continue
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
