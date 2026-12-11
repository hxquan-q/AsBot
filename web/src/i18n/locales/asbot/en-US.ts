// AsBot-only strings, mounted as the `asbot` namespace of each locale.
export default {
  bundledPlugins: {
    title: 'Bundled plugins',
    description:
      'Official plugins that ship with this platform. They install without an internet connection.',
    loadFailed: 'Could not load the bundled plugins.',
    empty: 'No bundled plugins are available.',
    installed: 'Installed',
    install: 'Install',
    update: 'Update to v{{version}}',
    installedVersion: 'v{{version}} installed',
  },
  digitalEmployees: {
    workflowSubscriptionsCount: 'Subscriptions: {{count}}',
    searchEmployees: 'Search employees or channels',
    title: 'Digital employees',
    description:
      'Each digital employee has its own identity, model, knowledge and tools. Your employees use it in the business system and on the workbench.',
    create: 'New digital employee',
    uncategorized: 'Uncategorized',
    enabled: 'Enabled',
    disabled: 'Disabled',
    accessAll: 'All employees',
    accessByRole: 'By role',
    accessRoles: 'Roles: {{roles}}',
    accessNoRole: 'Not granted to any role',
    nameSeparator: ', ',
    quotedName: '"{{name}}"',
    sharedWithEmployees:
      'Settings shared with other digital employees: {{count}}',
    more: 'More actions',
    copy: 'Duplicate',
    saveToOpen: 'Save your changes before opening {{name}}.',
    keepEditing: 'Keep editing',
    saveAndContinue: 'Save and continue',
    discardAndReturn: 'Discard and return',
    discardBotEdits: 'Discard unsaved settings?',
    eligibility: 'Access eligibility',
    noAccess: 'No access',
    openBot: 'Channel and routing settings',
    openProcessor: 'Processor settings',
    copied: 'Digital employee duplicated',
    copyFailed: 'Could not duplicate the digital employee',
    copyName: '{{name}} (copy)',
    deleteTitle: 'Delete "{{name}}"?',
    deleteDescription: 'Employees can no longer use it. This cannot be undone.',
    deleteKeepsShared:
      'Its settings are kept because {{names}} still use them.',
    deleteKeepsChat:
      'The Chat it uses is kept. If it is no longer needed, delete it on its processor page in Advanced.',
    deleteProcessor: 'Also delete its own settings',
    deleteProcessorHint:
      'The processor that holds its identity, model and tools. No other bot uses it.',
    deletedKeptProcessor:
      'The digital employee was deleted, but its settings could not be deleted.',
    createDescription:
      'Set who it is. Knowledge, tools and access can be added on its page afterwards.',
    name: 'Name',
    namePlaceholder: 'e.g. Equipment maintenance assistant',
    nameRequired: 'Enter a name.',
    oneLine: 'One-line description',
    oneLinePlaceholder:
      'e.g. Answers questions about equipment faults and repair records',
    identity: 'Identity',
    identityHint:
      'Becomes the system prompt: it tells the model who it is, so it introduces itself by this name.',
    resetIdentity: 'Use the template',
    identityTemplate:
      'You are "{{name}}", a digital employee of this company. Answer colleagues clearly and professionally. When you are not sure, say so instead of making up data. When you introduce yourself, say only that you are {{name}}; do not mention the underlying model or its provider.',
    identityNamePlaceholder: 'this digital employee',
    connection: 'Business system connection',
    connectionInherited:
      'Uses the token settings of "{{name}}": public key, issuer, audience and user claims.',
    connectionNew: "Enter how your business system signs its users' tokens.",
    editConnection: 'Edit',
    keyRequired: 'Enter the token public key.',
    created: 'Digital employee created',
    createFailed: 'Could not create the digital employee',
    createSubmit: 'Create',
    noRunner: 'No runner is available. Install or enable a runner first.',
    saved: 'Saved',
    saveFailed: 'Could not save',
    unsaved: 'Unsaved changes',
    tabOrchestration: 'Design',
    tabAccess: 'Access',
    tabRuns: 'Runs',
    tabSessions: 'Sessions',
    persona: 'Persona and reply logic',
    insertIdentity: 'Insert identity template',
    tools: 'Tools',
    toolsInAdvanced: 'Configure extensions and tools',
    manageTools: 'Manage tools',
    workbench: 'Display',
    starterCount: 'Starter prompts: {{count}}',
    limits: 'Usage limits',
    monthlyTokens: '{{tokens}} tokens per employee per month',
    noLimit: 'No limit',
    moreSettings:
      'Manage context, runtime and sandbox options in processor settings.',
    preview: 'Preview and debug',
    previewHint: 'Send a message to see how it replies.',
    previewUnavailable: 'Set up its settings first to preview it.',
    previewNoPermission: 'You do not have permission to run a preview.',
    sharedBanner:
      'These settings are also used by {{names}}. Changes here affect all of them.',
    makeDedicated: 'Make its own copy',
    madeDedicated: 'This digital employee now has its own settings',
    makeDedicatedFailed: 'Could not copy the settings',
    saveFirst: 'Save your changes first',
    savedNotApplied: 'The routes were saved, but the bot could not apply them.',
    rollbackFailed:
      'The processor just created could not be removed. Delete it on the processor pages in Advanced.',
    unsupportedProcessor: 'Only an Agent or a Chat can be copied.',
    notRouted:
      'No message route could be pointed at it. Change the bot routes in Advanced.',
    otherTargetBanner:
      'Its messages go to a workflow or a plugin processor; that kind is managed in Advanced.',
    needsManage: 'Viewing this needs the manage permission.',
    chatBanner:
      'This digital employee uses a Chat (the earlier processor type). Its extensions and tools are managed on the processor page.',
    legacyChatBanner:
      'This digital employee uses a Chat in an earlier configuration format. Migrate it on the processor page before editing it here.',
    noProcessorBanner:
      'Messages to this digital employee are not routed to any Agent or Chat yet.',
    missingProcessorBanner:
      'The processor this digital employee was routed to no longer exists.',
    createDedicated: 'Create its own settings',
    createdDedicated: 'Settings created',
    runnerUnavailable:
      'The runner of its processor is not available. Open the processor to choose another one.',
    noProcessorRuns: 'There is no processor yet, so there are no runs.',
    accessTitle: 'Who may use it',
    accessDescription:
      'Employees are registered the first time they open any digital employee from the business system. Changes here apply immediately.',
    accessAllHint: 'Every employee signed in through the business system.',
    accessByRoleHint: 'Only employees who hold a role checked below.',
    grantingRoles: 'Roles granted',
    grantingRolesHint:
      'Changes apply immediately. Roles and their members are managed on the Employees page.',
    rolesNoPermission: 'You do not have permission to manage employee roles.',
    rolesChanged:
      'This role changed. Review the updated list before changing access.',
    rolesLoadFailed: 'Could not load the roles.',
    noRoles: 'No roles yet. Create them under Roles and permissions.',
    roleGranted: '"{{role}}" can now use it',
    roleRevoked: '"{{role}}" can no longer use it',
    roleUpdateFailed: 'Could not update the role',
    employeesTitle: 'Registered employees',
    employeesHint:
      'The Access eligibility column shows who can use this digital employee and how access is granted.',
    employeesEmpty:
      'No employees yet. Employees appear here after they first open a digital employee from the business system.',
    connectionTitle: 'Chat address and tokens',
    connectionHint:
      'How the business system reaches this digital employee and signs its users in. Saved with the page.',
    routesTitle: 'Event routes',
    routesHint: 'Manage where this channel sends its events.',
    editRoutes: 'Edit routes',
    viewRoutes: 'View routes',
    noRoutes: 'No routes.',
    routePrivate: 'Private chat',
    routeGroup: 'Group chat',
    routeMentioned: 'When mentioned',
    routeDiscard: 'Discarded',
    routeOff: 'Off',
    loadFailed: 'Could not load the digital employees.',
    loadingChannelOptions: 'Loading channel configuration options…',
    channelOptionsFailed: 'Could not load channel configuration options',
    channelFieldsUnchecked: 'Required settings have not been checked.',
    tabChannels: 'Channels',
    tabTriggers: 'Triggers',
    tabConnection: 'Workbench connection',
    sharedShort: 'Shared settings',
    channelCount: 'Other channels: {{count}}',
    triggerCountsLoading: 'Loading trigger counts…',
    triggerCountsFailed:
      'Could not count active triggers because scheduled tasks did not load.',
    activeTriggers: 'Active triggers: {{count}}',
    personaHint:
      'Who it is and how it replies. How it handles the events of its triggers belongs here too.',
    toolsAndWorkbench: 'Tools and workbench',
    channelsAccessNotice:
      "Access (who may use it) applies only to the business system workbench. On other channels it answers the members of that platform's chats.",
    channelsTitle: 'Channels',
    channelsHint:
      'Where employees reach it. Every channel uses the same identity, model, knowledge and tools.',
    attachBot: 'Connect an existing channel',
    addChannel: 'Add channel',
    workbenchChannel: 'Business system workbench',
    channelSettings: 'Settings',
    enableChannel: 'Enable {{name}}',
    channelMore: 'More actions for {{name}}',
    detachChannel: 'Remove',
    deleteChannel: 'Delete channel',
    channelsNeedProcessor:
      'Create its own settings first; channels and triggers lead to them.',
    noChannels:
      'No other channels yet. Add one to reach it on WeCom, Feishu, DingTalk, Telegram and other platforms.',
    detachTitle: 'Remove "{{name}}" from this digital employee?',
    detachDescription:
      'Only its routes to this digital employee are removed. The bot and its other routes stay.',
    deleteChannelTitle: 'Delete the channel "{{name}}"?',
    deleteChannelDescription:
      'The bot is deleted, and this platform can no longer reach the digital employee. This cannot be undone.',
    defaultChannel: 'Default',
    channelMissingFields: 'Required fields: {{fields}}',
    fieldSeparator: ', ',
    editEventTrigger: 'Edit trigger: {{name}}',
    channelUnfinished: 'Setup not finished',
    channelDefaultName: '{{employee}} · {{platform}}',
    addChannelProgress: 'Step {{step}} of 3: {{title}}',
    addChannelStep1: 'Choose the platform',
    addChannelStep2: 'Name and credentials',
    addChannelStep3: 'Finish the setup',
    channelName: 'Channel name',
    addChannelCreatesDisabled:
      'The bot is created switched off. Its private messages and group messages that mention it go to this digital employee. You switch it on in the next step.',
    addChannelFailed: 'Could not add the channel',
    addChannelFinishHint:
      'The bot is created. Finish the setup on the platform with the details below, then switch it on.',
    channelSettingsIncomplete:
      "Some required settings are still empty. Fill them in below, or later under the channel's Settings.",
    channelEnabled: 'Channel enabled',
    channelSetupLoadFailed:
      'Channel created, but its connection details could not be loaded',
    previousStep: 'Back',
    createChannel: 'Create (switched off)',
    enableLater: 'Enable later',
    enableChannelNow: 'Enable',
    attachBotDescription:
      'Its messages will go to this digital employee. Its routes for other events stay as they are.',
    attachSelectionDescription:
      'Messages from {{channel}} will go to {{employee}}. Other event routes stay as they are.',
    channelPreviewChanged:
      'The channel changed. Review the updated destination before confirming.',
    channelNoLongerAvailable: 'This channel is no longer available to connect.',
    searchExistingChannels: 'Search by channel name or platform',
    noBotsToAttach: 'There is no other bot to use. Add a channel instead.',
    attachSubmit: 'Use this bot',
    channelAttached: 'Channel added',
    deleteChannels: 'Also delete its channels ({{count}})',
    deleteChannelsHint:
      'Their bots are deleted. If unchecked, they stay and keep answering with its settings.',
    deleteKeepsUsed:
      'Its settings are kept because other bots still route to them.',
    makeDedicatedChannels:
      'Choose the channels that move to the copy. The others keep the shared settings.',
    schedulesTitle: 'Scheduled tasks',
    schedulesHint:
      'Tasks that run it at set times, or have it speak in one of its channels.',
    addSchedule: 'New scheduled task',
    scheduleName: '{{name}} · scheduled task',
    schedulesChatOnlyChannels:
      'It uses a Chat, which can only answer in a chat, so its tasks speak in one of its channels.',
    schedulesChatNeedsChannel:
      'It uses a Chat, so its tasks can only speak in a channel. Add a channel first; the business system workbench cannot be written to first.',
    noSchedules: 'No scheduled tasks.',
    channelDisabled: 'Channel disabled',
    searchEvents: 'Search event triggers',
    eventsTitle: 'Event triggers',
    eventsHint:
      'Events of its channels other than messages, such as someone joining a group, that it handles.',
    addEventTrigger: 'Add event trigger',
    eventsNeedAgent:
      'Only an Agent handles events other than messages; it uses a Chat.',
    eventsNeedChannel:
      'Add a channel first: the business system workbench only sends messages.',
    noEventTriggers: 'No event triggers.',
    enableTrigger: 'Enable {{name}}',
    removeTrigger: 'Remove {{name}}',
    triggerAdded: 'Event trigger added',
    triggerRemoved: 'Event trigger removed',
    addEventTriggerDescription:
      "Choose a channel and one of its platform's events.",
    triggerChannel: 'Channel',
    selectListenerChannel: 'Choose a channel to view its subscriptions',
    triggerEvent: 'Event',
    chooseEvent: 'Choose an event',
    triggerOptionsChanged:
      'The channel or its events changed. Review the refreshed trigger list.',
    noEventsToAdd: 'This channel has no other events it can hand over.',
    eventsPersonaHint:
      'Describe how it should handle this event in its persona on the Design tab.',
    addEventTriggerSubmit: 'Add',
    sessionChannel: 'Channel',
    attachMovesFrom:
      'Its messages now go to the following; they will move here:',
    attachTargetEmployee: 'Digital employee {{names}}',
    deleteKeepsSharedChannels:
      'Its channels ({{count}}) are kept: with shared settings they may answer for the other digital employees too.',
    deleteKeepsBusyChannels:
      '{{names}} also work for something else (other routes, plugins or schedules) and are kept.',
    deleteChannelBusy:
      'It also works for something else (other routes, plugins, or schedules that run another processor), so it cannot be deleted here. Remove it from this digital employee first, or handle it on its bot page under Advanced.',
    deleteSchedules:
      'These scheduled tasks use what is deleted, so they are deleted too:',
    deleteSchedulesUnchecked: 'Could not check which scheduled tasks use it.',
    schedulesNotDeleted:
      'Some scheduled tasks could not be deleted, so what they use was kept',
    connectionLoadFailed: 'Could not load connection settings.',
    noWorkflowSubscriptions: 'This channel has no workflow subscriptions.',
    createWorkflow: 'New workflow',
    guide: {
      title: 'Set up digital employees',
      description:
        'Create digital employees, give each an identity, a model, knowledge and tools, and choose who may use it.',
    },
  },
  models: {
    deleteProvider: 'Delete provider',
  },
  alerts: {
    windowMinutes: '{{rule}}: time window (minutes)',
    failureThreshold: '{{rule}}: failure count',
  },
  chatPreview: {
    empty: 'Send a message to see how it replies.',
    starters: 'Starter prompts',
    message: 'Message',
    placeholder: 'Message (Enter to send, Shift+Enter for a new line)',
    send: 'Send',
    stop: 'Stop',
    clear: 'Clear conversation',
    thinking: 'Replying',
  },
};
