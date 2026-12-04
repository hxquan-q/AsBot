import sqlalchemy

from .base import Base


class BizSystemEmployee(Base):
    """A business system user who has opened one of the Workspace's embedded bots.

    The ``bizsystem`` adapter records the user named by each verified token, so
    administrators can assign bots to people who have actually signed in.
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

    __table_args__ = (sqlalchemy.UniqueConstraint('workspace_uuid', 'user_id', name='uq_bizsystem_employee'),)


class BizSystemEmployeeBot(Base):
    """A bot an employee may use when the bot admits assigned employees only."""

    __tablename__ = 'bizsystem_employee_bots'

    id = sqlalchemy.Column(sqlalchemy.Integer, primary_key=True, autoincrement=True)
    workspace_uuid = sqlalchemy.Column(
        sqlalchemy.String(36),
        sqlalchemy.ForeignKey('workspaces.uuid', ondelete='CASCADE'),
        nullable=False,
    )
    user_id = sqlalchemy.Column(sqlalchemy.String(255), nullable=False)
    bot_uuid = sqlalchemy.Column(sqlalchemy.String(255), nullable=False)
    created_at = sqlalchemy.Column(sqlalchemy.DateTime, nullable=False, server_default=sqlalchemy.func.now())

    __table_args__ = (
        sqlalchemy.UniqueConstraint('workspace_uuid', 'user_id', 'bot_uuid', name='uq_bizsystem_employee_bot'),
        sqlalchemy.ForeignKeyConstraint(
            ['workspace_uuid', 'user_id'],
            ['bizsystem_employees.workspace_uuid', 'bizsystem_employees.user_id'],
            name='fk_bizsystem_employee_bots_employee',
            ondelete='CASCADE',
        ),
        sqlalchemy.ForeignKeyConstraint(
            ['workspace_uuid', 'bot_uuid'],
            ['bots.workspace_uuid', 'bots.uuid'],
            name='fk_bizsystem_employee_bots_bot',
            ondelete='CASCADE',
        ),
    )
