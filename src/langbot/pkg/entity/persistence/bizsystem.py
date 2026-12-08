import sqlalchemy

from .base import Base


class BizSystemEmployee(Base):
    """A business system user who has opened one of the Workspace's embedded bots.

    The ``bizsystem`` adapter records the user named by each verified token, so
    administrators can give roles to people who have actually signed in.
    """

    __tablename__ = 'bizsystem_employees'

    id = sqlalchemy.Column(sqlalchemy.Integer, primary_key=True, autoincrement=True)
    workspace_uuid = sqlalchemy.Column(
        sqlalchemy.String(36),
        sqlalchemy.ForeignKey('workspaces.uuid', ondelete='CASCADE'),
        nullable=False,
    )
    # The user ID the business system puts in the token (claim ``user_id_claim``).
    user_id = sqlalchemy.Column(sqlalchemy.String(255), nullable=False)
    user_name = sqlalchemy.Column(sqlalchemy.String(255), nullable=False, server_default='')
    first_seen_at = sqlalchemy.Column(sqlalchemy.DateTime, nullable=False, server_default=sqlalchemy.func.now())
    last_seen_at = sqlalchemy.Column(sqlalchemy.DateTime, nullable=False, server_default=sqlalchemy.func.now())
    # The account the employee signs in to the employee workbench with. It is not a
    # member of any Workspace.
    account_uuid = sqlalchemy.Column(
        sqlalchemy.String(36),
        sqlalchemy.ForeignKey('users.uuid', ondelete='SET NULL', name='fk_bizsystem_employees_account'),
        nullable=True,
    )
    # The department the admin put the employee in, if any.
    department_id = sqlalchemy.Column(
        sqlalchemy.Integer,
        sqlalchemy.ForeignKey(
            'bizsystem_departments.id', ondelete='SET NULL', name='fk_bizsystem_employees_department'
        ),
        nullable=True,
    )

    __table_args__ = (
        sqlalchemy.UniqueConstraint('workspace_uuid', 'user_id', name='uq_bizsystem_employee'),
        sqlalchemy.Index('uq_bizsystem_employee_account', 'account_uuid', unique=True),
    )


class BizSystemDepartment(Base):
    """A department the admin groups employees in, for display and usage figures; it grants nothing."""

    __tablename__ = 'bizsystem_departments'

    id = sqlalchemy.Column(sqlalchemy.Integer, primary_key=True, autoincrement=True)
    workspace_uuid = sqlalchemy.Column(
        sqlalchemy.String(36),
        sqlalchemy.ForeignKey('workspaces.uuid', ondelete='CASCADE'),
        nullable=False,
    )
    name = sqlalchemy.Column(sqlalchemy.String(100), nullable=False)
    created_at = sqlalchemy.Column(sqlalchemy.DateTime, nullable=False, server_default=sqlalchemy.func.now())

    __table_args__ = (sqlalchemy.UniqueConstraint('workspace_uuid', 'name', name='uq_bizsystem_department'),)


class BizSystemRole(Base):
    """An employee role: the digital employees its holders may use when a bot admits granted employees only."""

    __tablename__ = 'bizsystem_roles'

    id = sqlalchemy.Column(sqlalchemy.Integer, primary_key=True, autoincrement=True)
    workspace_uuid = sqlalchemy.Column(
        sqlalchemy.String(36),
        sqlalchemy.ForeignKey('workspaces.uuid', ondelete='CASCADE'),
        nullable=False,
    )
    name = sqlalchemy.Column(sqlalchemy.String(100), nullable=False)
    created_at = sqlalchemy.Column(sqlalchemy.DateTime, nullable=False, server_default=sqlalchemy.func.now())

    __table_args__ = (
        sqlalchemy.UniqueConstraint('workspace_uuid', 'name', name='uq_bizsystem_role'),
        # The key the grant tables refer to, so a grant never names a role of another Workspace.
        sqlalchemy.UniqueConstraint('workspace_uuid', 'id', name='uq_bizsystem_role_workspace'),
        # A deleted role's ID is never handed out again, so a stale ID cannot reach a new role.
        {'sqlite_autoincrement': True},
    )


class BizSystemEmployeeRole(Base):
    """A role an employee holds."""

    __tablename__ = 'bizsystem_employee_roles'

    id = sqlalchemy.Column(sqlalchemy.Integer, primary_key=True, autoincrement=True)
    workspace_uuid = sqlalchemy.Column(
        sqlalchemy.String(36),
        sqlalchemy.ForeignKey('workspaces.uuid', ondelete='CASCADE'),
        nullable=False,
    )
    user_id = sqlalchemy.Column(sqlalchemy.String(255), nullable=False)
    role_id = sqlalchemy.Column(sqlalchemy.Integer, nullable=False)
    created_at = sqlalchemy.Column(sqlalchemy.DateTime, nullable=False, server_default=sqlalchemy.func.now())

    __table_args__ = (
        sqlalchemy.UniqueConstraint('workspace_uuid', 'user_id', 'role_id', name='uq_bizsystem_employee_role'),
        sqlalchemy.ForeignKeyConstraint(
            ['workspace_uuid', 'user_id'],
            ['bizsystem_employees.workspace_uuid', 'bizsystem_employees.user_id'],
            name='fk_bizsystem_employee_roles_employee',
            ondelete='CASCADE',
        ),
        sqlalchemy.ForeignKeyConstraint(
            ['workspace_uuid', 'role_id'],
            ['bizsystem_roles.workspace_uuid', 'bizsystem_roles.id'],
            name='fk_bizsystem_employee_roles_role',
            ondelete='CASCADE',
        ),
    )


class BizSystemRoleBot(Base):
    """A Business System bot a role grants."""

    __tablename__ = 'bizsystem_role_bots'

    id = sqlalchemy.Column(sqlalchemy.Integer, primary_key=True, autoincrement=True)
    workspace_uuid = sqlalchemy.Column(
        sqlalchemy.String(36),
        sqlalchemy.ForeignKey('workspaces.uuid', ondelete='CASCADE'),
        nullable=False,
    )
    role_id = sqlalchemy.Column(sqlalchemy.Integer, nullable=False)
    bot_uuid = sqlalchemy.Column(sqlalchemy.String(255), nullable=False)
    created_at = sqlalchemy.Column(sqlalchemy.DateTime, nullable=False, server_default=sqlalchemy.func.now())

    __table_args__ = (
        sqlalchemy.UniqueConstraint('workspace_uuid', 'role_id', 'bot_uuid', name='uq_bizsystem_role_bot'),
        sqlalchemy.ForeignKeyConstraint(
            ['workspace_uuid', 'role_id'],
            ['bizsystem_roles.workspace_uuid', 'bizsystem_roles.id'],
            name='fk_bizsystem_role_bots_role',
            ondelete='CASCADE',
        ),
        sqlalchemy.ForeignKeyConstraint(
            ['workspace_uuid', 'bot_uuid'],
            ['bots.workspace_uuid', 'bots.uuid'],
            name='fk_bizsystem_role_bots_bot',
            ondelete='CASCADE',
        ),
    )


class BizSystemAssistant(Base):
    """An employee's personal assistant: their own bot and the Pipeline that answers it.

    An employee configures it on the embedded assistant page of a Business System bot
    (the host bot), whose adapter config enables the feature and sets the monthly token limit.
    """

    __tablename__ = 'bizsystem_assistants'

    id = sqlalchemy.Column(sqlalchemy.Integer, primary_key=True, autoincrement=True)
    workspace_uuid = sqlalchemy.Column(
        sqlalchemy.String(36),
        sqlalchemy.ForeignKey('workspaces.uuid', ondelete='CASCADE'),
        nullable=False,
    )
    host_bot_uuid = sqlalchemy.Column(sqlalchemy.String(255), nullable=False)
    user_id = sqlalchemy.Column(sqlalchemy.String(255), nullable=False)
    bot_uuid = sqlalchemy.Column(sqlalchemy.String(255), nullable=False)
    pipeline_uuid = sqlalchemy.Column(sqlalchemy.String(255), nullable=False)
    created_at = sqlalchemy.Column(sqlalchemy.DateTime, nullable=False, server_default=sqlalchemy.func.now())

    __table_args__ = (
        sqlalchemy.UniqueConstraint('workspace_uuid', 'host_bot_uuid', 'user_id', name='uq_bizsystem_assistant'),
        sqlalchemy.UniqueConstraint('workspace_uuid', 'bot_uuid', name='uq_bizsystem_assistant_bot'),
        sqlalchemy.ForeignKeyConstraint(
            ['workspace_uuid', 'user_id'],
            ['bizsystem_employees.workspace_uuid', 'bizsystem_employees.user_id'],
            name='fk_bizsystem_assistants_employee',
            ondelete='CASCADE',
        ),
        sqlalchemy.ForeignKeyConstraint(
            ['workspace_uuid', 'host_bot_uuid'],
            ['bots.workspace_uuid', 'bots.uuid'],
            name='fk_bizsystem_assistants_host_bot',
            ondelete='CASCADE',
        ),
        sqlalchemy.ForeignKeyConstraint(
            ['workspace_uuid', 'bot_uuid'],
            ['bots.workspace_uuid', 'bots.uuid'],
            name='fk_bizsystem_assistants_bot',
            ondelete='CASCADE',
        ),
    )


class BizSystemAssistantMCPServer(Base):
    """A remote MCP server an employee connected to their personal assistant."""

    __tablename__ = 'bizsystem_assistant_mcp_servers'

    id = sqlalchemy.Column(sqlalchemy.Integer, primary_key=True, autoincrement=True)
    workspace_uuid = sqlalchemy.Column(
        sqlalchemy.String(36),
        sqlalchemy.ForeignKey('workspaces.uuid', ondelete='CASCADE'),
        nullable=False,
    )
    assistant_id = sqlalchemy.Column(
        sqlalchemy.Integer,
        sqlalchemy.ForeignKey('bizsystem_assistants.id', ondelete='CASCADE'),
        nullable=False,
    )
    server_uuid = sqlalchemy.Column(
        sqlalchemy.String(255),
        sqlalchemy.ForeignKey('mcp_servers.uuid', ondelete='CASCADE'),
        nullable=False,
        unique=True,
    )
    # The name the employee gave it; the MCP server itself has a generated name.
    label = sqlalchemy.Column(sqlalchemy.String(255), nullable=False)
    created_at = sqlalchemy.Column(sqlalchemy.DateTime, nullable=False, server_default=sqlalchemy.func.now())


class BizSystemAssistantUsage(Base):
    """Tokens a personal assistant's model calls used in one calendar month."""

    __tablename__ = 'bizsystem_assistant_usage'

    id = sqlalchemy.Column(sqlalchemy.Integer, primary_key=True, autoincrement=True)
    workspace_uuid = sqlalchemy.Column(
        sqlalchemy.String(36),
        sqlalchemy.ForeignKey('workspaces.uuid', ondelete='CASCADE'),
        nullable=False,
    )
    assistant_id = sqlalchemy.Column(
        sqlalchemy.Integer,
        sqlalchemy.ForeignKey('bizsystem_assistants.id', ondelete='CASCADE'),
        nullable=False,
    )
    # 'YYYY-MM' in the server's local time.
    month = sqlalchemy.Column(sqlalchemy.String(7), nullable=False)
    total_tokens = sqlalchemy.Column(sqlalchemy.BigInteger, nullable=False, server_default='0')

    __table_args__ = (sqlalchemy.UniqueConstraint('assistant_id', 'month', name='uq_bizsystem_assistant_usage'),)
