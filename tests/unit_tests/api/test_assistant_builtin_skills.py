import pytest

from langbot.pkg.api.http.service.assistant_builtin_skills import (
    list_builtin_skills,
    read_builtin_skill,
)


def test_im_bot_setup_carries_the_setup_playbook():
    text = read_builtin_skill('im-bot-setup', 1, 100)['content']
    for fact in (
        'pipeline.configure_local_agent',
        'plugin.permissions.update',
        'present_setup_plan',
        'bot.routes.preview',
    ):
        assert fact in text


def test_assistant_skill_catalog_is_bundled_and_paginated():
    names = {item['name'] for item in list_builtin_skills()}
    # AsBot provides only the product playbooks; langbot-docs teaches the upstream documentation.
    assert names == {'im-bot-setup', 'langbot-plugin-dev'}
    with pytest.raises(ValueError):
        read_builtin_skill('langbot-docs')

    first = read_builtin_skill('im-bot-setup', 1, 20)
    assert first['start_line'] == 1
    assert first['has_more'] is True
    second = read_builtin_skill('im-bot-setup', first['next_line'], 20)
    assert second['start_line'] == first['next_line']
    assert second['content'] != first['content']


def test_paging_on_with_the_returned_resource_name_works():
    # A result names its file SKILL.md; models pass that back for the next page (read_failed on Cloud, LANG-871).
    first = read_builtin_skill('im-bot-setup', 1, 20)
    again = read_builtin_skill('im-bot-setup', first['next_line'], 20, resource=first['resource'])
    assert again['start_line'] == first['next_line'] and again['content']


def test_assistant_skill_does_not_resolve_workspace_skills():
    result = read_builtin_skill('langbot-plugin-dev')
    assert result['name'] == 'langbot-plugin-dev'
    assert result['resource'] == 'SKILL.md'
    assert 'description:' in result['content']


def test_skill_resources_are_listed_and_readable():
    skills = {item['name']: item for item in list_builtin_skills()}
    assert skills['im-bot-setup']['resources'] == 0
    assert skills['langbot-plugin-dev']['resources'] == 1
    pitfalls = read_builtin_skill('langbot-plugin-dev', resource='sdk-pitfalls.md')
    assert 'MessageChain' in pitfalls['content']


@pytest.mark.parametrize(
    'resource',
    ['../SKILL.md', '/etc/passwd', 'deploy/../../SKILL.md', 'sdk-pitfalls.png', '', 'missing.txt'],
)
def test_skill_rejects_unsafe_or_missing_resources(resource):
    with pytest.raises(ValueError):
        read_builtin_skill('langbot-plugin-dev', resource=resource)


def test_skill_read_tool_accepts_a_resource():
    from langbot.pkg.api.http.service.assistant_tools import AssistantSkillRead

    args = AssistantSkillRead.model_validate({'name': 'langbot-plugin-dev', 'resource': 'sdk-pitfalls.md'})
    assert args.resource == 'sdk-pitfalls.md'
    assert AssistantSkillRead.model_validate({'name': 'langbot-plugin-dev'}).resource is None
