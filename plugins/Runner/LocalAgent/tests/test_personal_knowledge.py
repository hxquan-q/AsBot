import json
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from langbot_plugin.api.entities.builtin.provider.message import LLMInvokeResult, Message

from pkg.personal_knowledge import answer


@pytest.mark.asyncio
async def test_personal_answer_requires_approved_primary_and_frozen_model():
    request = {"model": "approved", "question": "Synthetic?", "sources": [{"content": "Synthetic."}]}
    api = SimpleNamespace(get_allowed_models=lambda: [], invoke_llm_with_usage=AsyncMock())
    ctx = SimpleNamespace(config={"model": {"primary": "approved", "fallbacks": ["other"]}})
    with pytest.raises(ValueError):
        await answer(api, ctx, request)
    api.get_allowed_models = lambda: [SimpleNamespace(model_id="approved")]
    ctx.config["model"]["primary"] = "other"
    with pytest.raises(ValueError):
        await answer(api, ctx, request)
    api.invoke_llm_with_usage.assert_not_awaited()


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "statement",
    [
        {"text": "Unsupported", "sources": [2]},
        {"text": "False citation [93]", "sources": [1]},
        {"text": "Missing", "sources": []},
        {"text": "Not a citation", "sources": [True]},
    ],
)
async def test_personal_answer_rejects_untraceable_model_output(statement):
    ctx = SimpleNamespace(config={"model": "primary"})
    response = LLMInvokeResult(message=Message(role="assistant", content=json.dumps({"statements": [statement]})))
    api = SimpleNamespace(
        get_allowed_models=lambda: [SimpleNamespace(model_id="primary")],
        invoke_llm_with_usage=AsyncMock(return_value=response),
    )
    with pytest.raises(ValueError):
        await answer(api, ctx, {"model": "primary", "question": "test", "sources": [{"content": "fixture"}]})
    assert api.invoke_llm_with_usage.await_args.kwargs["funcs"] == []
