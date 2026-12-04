from ...i18n import t
from .. import entities, stage
from ..pool import get_query_execution_context


@stage.stage_class('RequireAssistantQuota')
class AssistantQuota(stage.PipelineStage):
    """Stops a business system employee's personal assistant once it may not answer.

    Only the Pipelines of personal assistants carry this stage. It interrupts when the host
    bot turned personal assistants off, admits assigned employees only and the owner is no
    longer one of them, or the assistant used its monthly token limit.
    """

    async def process(self, query, stage_inst_name):
        denial = await self.ap.bizsystem_assistant_service.check_quota(
            get_query_execution_context(query), query.pipeline_uuid
        )
        if denial is None:
            return entities.StageProcessResult(result_type=entities.ResultType.CONTINUE, new_query=query)
        if denial['reason'] == 'exhausted':
            message = t(
                'This assistant has used its monthly limit of {limit} tokens. It works again next month.',
                limit=denial['limit'],
            )
            error_code = 'assistant_monthly_tokens_exhausted'
        elif denial['reason'] == 'not_assigned':
            message = t(
                'This assistant is paused: its owner is no longer assigned to its business system bot. '
                'Ask your administrator.'
            )
            error_code = 'assistant_owner_not_assigned'
        else:
            message = t('Personal assistants are turned off. Ask your administrator.')
            error_code = 'assistant_disabled'
        return entities.StageProcessResult(
            result_type=entities.ResultType.INTERRUPT,
            new_query=query,
            user_notice=message,
            error_notice=message,
            structured_error={'error_code': error_code, 'message': message, 'quota': denial},
        )
