def accounts(config):
    entries = {}
    if config.get('api_key'):
        entries['default'] = {'name': config.get('default_account_name') or '默认账号', 'api_key': config['api_key']}
    for account_id, entry in (config.get('accounts') or {}).items():
        if account_id != 'default' and isinstance(entry, dict) and entry.get('name') and entry.get('api_key'):
            entries[account_id] = entry
    return entries


def selected_libraries(settings):
    if 'libraries' in settings:
        selected = settings['libraries']
    else:
        selected = [{'account_id': 'default', 'id': settings.get('knowledge_base_id')}]
    if not isinstance(selected, list) or not selected:
        raise ValueError('Select at least one library')
    groups = {}
    for item in selected:
        if not isinstance(item, dict) or not all(
            isinstance(item.get(k), str) and item[k].strip() for k in ('account_id', 'id')
        ):
            raise ValueError('A library requires an account and library ID')
        groups.setdefault(item['account_id'], {})[item['id']] = item.get('name') or item['id']
    return groups
