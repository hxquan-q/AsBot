"""A workbench task holds the files its runs export until the task is deleted."""
# ruff: noqa: F811

from dataclasses import replace
import uuid

import pytest
import sqlalchemy as sa

from langbot.pkg.api.context import PrincipalContext, PrincipalType
from langbot.pkg.entity.persistence.artifact import Artifact, ArtifactReference
from tests.integration.storage.test_artifact_run_outputs import _BODY, _create, _end_run, _start_run
from tests.integration.storage.test_artifacts import (
    artifact_replicas,  # noqa: F401 -- pytest fixture
    persistence_case,  # noqa: F401 -- fixture dependency
    replicas,  # noqa: F401 -- fixture dependency
)

pytestmark = [pytest.mark.integration, pytest.mark.asyncio]
HOLDER = 'workbench_task'


async def _pins(case, artifact_id):
    async with case.a.app.persistence_mgr.tenant_uow(case.a.context.workspace_uuid) as uow:
        return (
            (
                await uow.execute(
                    sa.select(ArtifactReference.holder_type, ArtifactReference.holder_id).where(
                        ArtifactReference.artifact_id == artifact_id
                    )
                )
            )
            .tuples()
            .all()
        )


async def _row(case, artifact_id):
    async with case.a.app.persistence_mgr.tenant_uow(case.a.context.workspace_uuid) as uow:
        return (await uow.execute(sa.select(Artifact.__table__).where(Artifact.id == artifact_id))).mappings().first()


async def test_a_task_keeps_its_run_outputs_past_the_run_until_it_is_deleted(artifact_replicas):
    case = artifact_replicas
    system = replace(case.a.context, trigger_principal=PrincipalContext(PrincipalType.SYSTEM))
    task, other_task = str(uuid.uuid4()), str(uuid.uuid4())
    context = await _start_run(case)
    run_id = context.trigger_principal.run_id
    first = await _create(case, context, 'demo-first.csv')

    retained = await case.a.app.artifact_service.retain_run_outputs(system, run_id, holder_type=HOLDER, holder_id=task)
    assert [item['id'] for item in retained] == [first['id']] and retained[0]['lifecycle'] == 'persistent'
    # A later tool call pins only what is new.
    second = await _create(case, context, 'demo-second.csv')
    retained = await case.b.app.artifact_service.retain_run_outputs(system, run_id, holder_type=HOLDER, holder_id=task)
    assert [item['id'] for item in retained] == [second['id']]
    retained = await case.a.app.artifact_service.retain_run_outputs(system, run_id, holder_type=HOLDER, holder_id=task)
    assert retained == []

    # Run end expires only outputs nothing holds, so collection leaves the task's files.
    await _end_run(case, context)
    assert await case.a.app.artifact_service.expire_run_outputs(context) == 0
    assert await case.b.app.artifact_service.collect_expired(system) == 0
    read = await case.b.app.artifact_service.read_business(system, first['id'], holder_type=HOLDER, holder_id=task)
    assert read['content'] == _BODY and read['metadata']['id'] == first['id']
    # Holding is not a grant to any other task.
    with pytest.raises(FileNotFoundError):
        await case.a.app.artifact_service.read_business(system, first['id'], holder_type=HOLDER, holder_id=other_task)

    assert await case.a.app.artifact_service.release_holder(system, holder_type=HOLDER, holder_id=task) == 2
    assert await _pins(case, first['id']) == [] and (await _row(case, first['id']))['expires_at'] is not None
    with pytest.raises(FileNotFoundError):
        await case.b.app.artifact_service.read_business(system, first['id'], holder_type=HOLDER, holder_id=task)
    assert await case.b.app.artifact_service.collect_expired(system) == 2
    assert await case.a.app.artifact_service.release_holder(system, holder_type=HOLDER, holder_id=task) == 0


async def test_releasing_a_task_keeps_a_file_another_holder_still_needs(artifact_replicas):
    case = artifact_replicas
    system = replace(case.a.context, trigger_principal=PrincipalContext(PrincipalType.SYSTEM))
    task, other_task = str(uuid.uuid4()), str(uuid.uuid4())
    context = await _start_run(case)
    output = await _create(case, context)
    for holder_id in (task, other_task):
        await case.a.app.artifact_service.retain_run_outputs(
            system, context.trigger_principal.run_id, holder_type=HOLDER, holder_id=holder_id
        )
    await _end_run(case, context)

    await case.a.app.artifact_service.release_holder(system, holder_type=HOLDER, holder_id=task)

    assert await _pins(case, output['id']) == [(HOLDER, other_task)]
    assert (await _row(case, output['id']))['expires_at'] is None
    assert await case.b.app.artifact_service.collect_expired(system) == 0


@pytest.mark.parametrize('holder_type', ['principal', 'read_lease', 'run_input'])
async def test_a_caller_cannot_pin_outputs_under_a_reference_kind_of_its_choosing(artifact_replicas, holder_type):
    case = artifact_replicas
    system = replace(case.a.context, trigger_principal=PrincipalContext(PrincipalType.SYSTEM))
    context = await _start_run(case)
    await _create(case, context)

    with pytest.raises(ValueError, match='Invalid artifact reference'):
        await case.a.app.artifact_service.retain_run_outputs(
            system, context.trigger_principal.run_id, holder_type=holder_type, holder_id=str(uuid.uuid4())
        )
    with pytest.raises(ValueError, match='Invalid artifact reference'):
        await case.a.app.artifact_service.release_holder(system, holder_type=holder_type, holder_id=str(uuid.uuid4()))
