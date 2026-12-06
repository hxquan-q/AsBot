import sqlalchemy

from .base import Base


class WorkbenchTask(Base):
    """A task an employee works in on the workbench: one conversation with one bot."""

    __tablename__ = 'workbench_tasks'

    uuid = sqlalchemy.Column(sqlalchemy.String(36), primary_key=True)
    workspace_uuid = sqlalchemy.Column(
        sqlalchemy.String(36),
        sqlalchemy.ForeignKey('workspaces.uuid', ondelete='CASCADE'),
        nullable=False,
    )
    user_id = sqlalchemy.Column(sqlalchemy.String(255), nullable=False)
    bot_uuid = sqlalchemy.Column(sqlalchemy.String(255), nullable=False)
    title = sqlalchemy.Column(sqlalchemy.String(100), nullable=False, server_default='')
    created_at = sqlalchemy.Column(sqlalchemy.DateTime, nullable=False, server_default=sqlalchemy.func.now())
    updated_at = sqlalchemy.Column(sqlalchemy.DateTime, nullable=False, server_default=sqlalchemy.func.now())
    # When the employee pinned the task; null when it is not pinned.
    pinned_at = sqlalchemy.Column(sqlalchemy.DateTime, nullable=True)
    # When the employee last opened the task; a run finished after it is unread. Null for tasks
    # created before the column, which count as read until opened.
    read_at = sqlalchemy.Column(sqlalchemy.DateTime, nullable=True)

    __table_args__ = (
        sqlalchemy.ForeignKeyConstraint(
            ['workspace_uuid', 'user_id'],
            ['bizsystem_employees.workspace_uuid', 'bizsystem_employees.user_id'],
            name='fk_workbench_tasks_employee',
            ondelete='CASCADE',
        ),
        sqlalchemy.ForeignKeyConstraint(
            ['workspace_uuid', 'bot_uuid'],
            ['bots.workspace_uuid', 'bots.uuid'],
            name='fk_workbench_tasks_bot',
            ondelete='CASCADE',
        ),
        sqlalchemy.Index('ix_workbench_tasks_owner', 'workspace_uuid', 'user_id', 'updated_at'),
    )
