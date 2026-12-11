// AsBot-only strings, mounted as the `asbot` namespace of each locale.
export default {
  bundledPlugins: {
    title: '同梱プラグイン',
    description:
      'プラットフォームに同梱された公式プラグインです。インターネット接続なしでインストールできます。',
    loadFailed: '同梱プラグインを読み込めませんでした。',
    empty: 'インストールできる同梱プラグインはありません。',
    installed: 'インストール済み',
    install: 'インストール',
    update: 'v{{version}} に更新',
    installedVersion: 'v{{version}} をインストール済み',
  },
  digitalEmployees: {
    workflowSubscriptionsCount: '購読数：{{count}}',
    searchEmployees: '社員名、説明、チャネル名で検索',
    title: 'デジタル社員',
    description:
      'デジタル社員はそれぞれ独自の役割設定、モデル、ナレッジ、ツールを持ち、従業員が業務システムとワークベンチで利用します。',
    create: 'デジタル社員を作成',
    uncategorized: '未分類',
    enabled: '有効',
    disabled: '無効',
    accessAll: '全従業員',
    accessByRole: 'ロールで許可',
    accessRoles: 'ロール：{{roles}}',
    accessNoRole: 'どのロールにも許可されていません',
    nameSeparator: '、',
    quotedName: '「{{name}}」',
    sharedWithEmployees: '他のデジタル社員 {{count}} 件と設定を共有',
    more: 'その他の操作',
    copy: '複製',
    saveToOpen: '変更を保存すると「{{name}}」が開きます。',
    keepEditing: '編集を続ける',
    saveAndContinue: '保存して続ける',
    discardAndReturn: '破棄して戻る',
    discardBotEdits: '未保存の変更を破棄しますか？',
    eligibility: '利用資格',
    noAccess: '利用不可',
    openBot: 'チャネルとルーティング設定',
    openProcessor: 'プロセッサー設定',
    copied: 'デジタル社員を複製しました',
    copyFailed: 'デジタル社員を複製できませんでした',
    copyName: '{{name}}（コピー）',
    deleteTitle: '「{{name}}」を削除しますか？',
    deleteDescription:
      '削除すると従業員は利用できなくなります。この操作は元に戻せません。',
    deleteKeepsShared: '{{names}}がまだ使っているため、設定は削除されません。',
    deleteKeepsChat:
      '使用しているチャットは残ります。不要なら詳細設定のプロセッサーのページで削除できます。',
    deleteProcessor: '専用の設定も削除する',
    deleteProcessorHint:
      '役割設定、モデル、ツールを保持するプロセッサーです。他のボットは使っていません。',
    deletedKeptProcessor:
      'デジタル社員は削除しましたが、専用の設定は削除できませんでした。',
    createDescription:
      'まず役割を決めます。ナレッジ、ツール、利用範囲は作成後に詳細ページで追加できます。',
    name: '名前',
    namePlaceholder: '例：設備保全デジタル社員',
    nameRequired: '名前を入力してください。',
    oneLine: 'ひとこと説明',
    oneLinePlaceholder: '例：設備の故障や保全記録に関する質問に答えます',
    identity: '役割設定',
    identityHint:
      'システムプロンプトとして、モデルに自分が誰かを伝えます。自己紹介ではこの名前を使います。',
    resetIdentity: 'テンプレートに戻す',
    identityTemplate:
      'あなたは「{{name}}」、この会社のデジタル社員です。同僚の質問に簡潔かつ丁寧な日本語で答えてください。確信が持てないときはそのように伝え、データを作り上げないでください。自己紹介では {{name}} であるとだけ述べ、基盤のモデルやその提供元には触れないでください。',
    identityNamePlaceholder: 'このデジタル社員',
    connection: '業務システム連携',
    connectionInherited:
      '「{{name}}」のトークン設定（公開鍵、発行者、対象者、ユーザーのクレーム）を引き継ぎます。',
    connectionNew:
      '業務システムがユーザーのトークンに署名する方法を入力してください。',
    editConnection: '編集',
    keyRequired: 'トークン公開鍵を入力してください。',
    created: 'デジタル社員を作成しました',
    createFailed: 'デジタル社員を作成できませんでした',
    createSubmit: '作成',
    noRunner:
      '利用できるランナーがありません。先にランナーをインストールするか有効にしてください。',
    saved: '保存しました',
    saveFailed: '保存できませんでした',
    unsaved: '未保存の変更があります',
    tabOrchestration: '編成',
    tabAccess: '利用範囲',
    tabRuns: '実行履歴',
    tabSessions: 'セッション',
    persona: 'ペルソナと応答ロジック',
    insertIdentity: '役割テンプレートを挿入',
    tools: 'ツール',
    toolsInAdvanced: '拡張機能とツールを設定',
    manageTools: 'ツールを管理',
    workbench: '表示',
    starterCount: '依頼の例 {{count}} 件',
    limits: '利用上限',
    monthlyTokens: '従業員ごとに月 {{tokens}} トークン',
    noLimit: '上限なし',
    moreSettings:
      'コンテキスト、実行環境、サンドボックスはプロセッサー設定で管理します。',
    preview: 'プレビューとデバッグ',
    previewHint: 'メッセージを送って応答を確認します。',
    previewUnavailable: '設定を用意するとプレビューできます。',
    previewNoPermission: 'プレビューを実行する権限がありません。',
    sharedBanner:
      'この設定は{{names}}でも使われています。ここでの変更はすべてに反映されます。',
    makeDedicated: '専用にコピー',
    madeDedicated: 'このデジタル社員に専用の設定をコピーしました',
    makeDedicatedFailed: '設定をコピーできませんでした',
    saveFirst: '先に変更を保存してください',
    savedNotApplied:
      'ルートは保存されましたが、ボットに新しい設定を適用できませんでした。',
    rollbackFailed:
      '作成したプロセッサーを削除できませんでした。詳細設定のプロセッサーのページで削除してください。',
    unsupportedProcessor: 'コピーできるのは Agent かチャットだけです。',
    notRouted:
      '処理を任せられるメッセージルートがありません。詳細設定でボットのルートを変更してください。',
    otherTargetBanner:
      'このデジタル社員のメッセージはワークフローまたはプラグインプロセッサーが処理します。この種類の設定は詳細設定で管理します。',
    needsManage: '表示するには管理権限が必要です。',
    chatBanner:
      'このデジタル社員はチャット（以前のプロセッサー）を使っています。拡張とツールはプロセッサーのページで管理します。',
    legacyChatBanner:
      'このデジタル社員が使うチャットは以前の設定形式です。プロセッサーのページで移行してからここで編集してください。',
    noProcessorBanner:
      'このデジタル社員へのメッセージは、まだどの Agent やチャットにも渡されていません。',
    missingProcessorBanner:
      'このデジタル社員が使っていたプロセッサーはもう存在しません。',
    createDedicated: '専用の設定を作成',
    createdDedicated: '専用の設定を作成しました',
    runnerUnavailable:
      'プロセッサーのランナーが利用できません。プロセッサーを開いて別のランナーを選んでください。',
    noProcessorRuns: 'プロセッサーがまだないため、実行履歴はありません。',
    accessTitle: '利用できる人',
    accessDescription:
      '従業員は、業務システムからいずれかのデジタル社員を初めて開いたときに登録されます。ここでの変更はすぐに反映されます。',
    accessAllHint: '業務システムでログインしたすべての従業員。',
    accessByRoleHint: '下でチェックしたロールを持つ従業員だけ。',
    grantingRoles: '許可するロール',
    grantingRolesHint:
      'チェックはすぐに反映されます。ロールとメンバーは「従業員」ページで管理します。',
    rolesNoPermission: '従業員ロールを管理する権限がありません。',
    rolesChanged:
      'ロールが変更されました。最新の一覧を確認してから権限を変更してください。',
    rolesLoadFailed: 'ロールを読み込めませんでした。',
    noRoles: 'ロールはまだありません。「ロールと権限」で作成してください。',
    roleGranted: '「{{role}}」が利用できるようになりました',
    roleRevoked: '「{{role}}」は利用できなくなりました',
    roleUpdateFailed: 'ロールを更新できませんでした',
    employeesTitle: '登録済みの従業員',
    employeesHint:
      '「利用資格」列で各従業員の利用可否と権限の付与方法を確認できます。',
    employeesEmpty:
      '従業員はまだいません。業務システムからデジタル社員を初めて開くと、ここに表示されます。',
    connectionTitle: '会話アドレスとトークン',
    connectionHint:
      '業務システムがこのデジタル社員にアクセスし、ユーザーを確認する方法です。ページと一緒に保存されます。',
    routesTitle: 'イベントルート',
    routesHint: 'このチャネルが受信したイベントの転送先を設定します。',
    editRoutes: 'ルートを編集',
    viewRoutes: 'ルートを表示',
    noRoutes: 'ルートはありません。',
    routePrivate: '個別チャット',
    routeGroup: 'グループチャット',
    routeMentioned: 'メンション時',
    routeDiscard: '破棄',
    routeOff: '無効',
    loadFailed: 'デジタル従業員を読み込めませんでした。',
    loadingChannelOptions: 'チャネルの設定項目を読み込み中…',
    channelOptionsFailed: 'チャネルの設定項目を読み込めませんでした',
    channelFieldsUnchecked: '必須項目は未確認です。',
    tabChannels: 'チャネル',
    tabTriggers: 'トリガー',
    tabConnection: 'ワークベンチ接続',
    sharedShort: '設定を共有',
    channelCount: 'ほかのチャネル：{{count}}',
    triggerCountsLoading: '有効なトリガーを集計中…',
    triggerCountsFailed:
      'スケジュール済みタスクを読み込めなかったため、有効なトリガーを集計できません。',
    activeTriggers: '有効なトリガー：{{count}}',
    personaHint:
      '誰としてどう返答するか。トリガーのイベントをどう扱うかもここに書きます。',
    toolsAndWorkbench: 'ツールとワークベンチ',
    channelsAccessNotice:
      '「利用範囲」のロール付与は業務システムのワークベンチにのみ適用されます。ほかのチャネルでは、そのプラットフォームのグループや会話のメンバーに応答します。',
    channelsTitle: 'チャネル',
    channelsHint:
      '従業員が利用する場所です。すべてのチャネルで同じアイデンティティ、モデル、ナレッジ、ツールを使います。',
    attachBot: '既存のチャネルを接続',
    addChannel: 'チャネルを追加',
    workbenchChannel: '業務システムのワークベンチ',
    channelSettings: '設定',
    enableChannel: '{{name}} を有効にする',
    channelMore: '{{name}} のその他の操作',
    detachChannel: '外す',
    deleteChannel: 'チャネルを削除',
    channelsNeedProcessor:
      '先に専用設定を作成してください。チャネルとトリガーはそこに届きます。',
    noChannels:
      'ほかのチャネルはまだありません。追加すると WeCom、Feishu、DingTalk、Telegram などで利用できます。',
    detachTitle: '「{{name}}」をこのデジタル従業員から外しますか？',
    detachDescription:
      'このデジタル従業員へのルートだけを外します。ボットとそのほかのルートは残ります。',
    deleteChannelTitle: 'チャネル「{{name}}」を削除しますか？',
    deleteChannelDescription:
      'ボットが削除され、このプラットフォームからはデジタル従業員を利用できなくなります。元に戻せません。',
    defaultChannel: '既定',
    channelMissingFields: '未入力の必須項目：{{fields}}',
    fieldSeparator: '、',
    editEventTrigger: 'トリガーを編集：{{name}}',
    channelUnfinished: '接続未完了',
    channelDefaultName: '{{employee}} · {{platform}}',
    addChannelProgress: 'ステップ {{step}}/3：{{title}}',
    addChannelStep1: 'プラットフォームを選択',
    addChannelStep2: '名前と認証情報',
    addChannelStep3: 'セットアップを完了',
    channelName: 'チャネル名',
    addChannelCreatesDisabled:
      'ボットは無効の状態で作成され、個人チャットとメンションされたグループのメッセージはこのデジタル従業員に届きます。次のステップで有効にします。',
    addChannelFailed: 'チャネルを追加できませんでした',
    addChannelFinishHint:
      'ボットを作成しました。下の情報でプラットフォーム側の設定を完了してから有効にしてください。',
    channelSettingsIncomplete:
      '必須の設定が空のままです。下で入力するか、あとでチャネルの「設定」で入力してください。',
    channelEnabled: 'チャネルを有効にしました',
    channelSetupLoadFailed:
      'チャネルは作成されましたが、接続情報を読み込めませんでした',
    previousStep: '戻る',
    createChannel: '作成（無効）',
    enableLater: 'あとで有効にする',
    enableChannelNow: '有効にする',
    attachBotDescription:
      'メッセージはこのデジタル従業員に届くようになります。ほかのイベントのルートはそのままです。',
    attachSelectionDescription:
      '「{{channel}}」からのメッセージは「{{employee}}」が処理します。他のイベントのルートは維持されます。',
    channelPreviewChanged:
      'チャネル情報が変更されました。最新の転送先を確認してから確定してください。',
    channelNoLongerAvailable: 'このチャネルは接続候補から外れました。',
    searchExistingChannels: 'チャネル名またはプラットフォームで検索',
    noBotsToAttach:
      '使えるボットがありません。「チャネルを追加」を使ってください。',
    attachSubmit: 'このボットを使う',
    channelAttached: 'チャネルを追加しました',
    deleteChannels: 'チャネル（{{count}} 件）も削除する',
    deleteChannelsHint:
      'チャネルのボットを削除します。チェックしない場合は残り、この設定で応答し続けます。',
    deleteKeepsUsed:
      'ほかのボットがまだ設定にルーティングしているため、設定は残ります。',
    makeDedicatedChannels:
      'コピーへ移すチャネルを選んでください。ほかのチャネルは共有設定を使い続けます。',
    schedulesTitle: 'スケジュールタスク',
    schedulesHint:
      '決まった時刻に実行させたり、チャネルで発言させたりするタスクです。',
    addSchedule: 'スケジュールタスクを作成',
    scheduleName: '{{name}} · スケジュールタスク',
    schedulesChatOnlyChannels:
      'チャット（旧型の処理器）を使っており、チャットでしか応答できないため、タスクはチャネルで発言します。',
    schedulesChatNeedsChannel:
      'チャット（旧型の処理器）を使っているため、タスクはチャネルでしか発言できません。先にチャネルを追加してください。業務システムのワークベンチには自分から送信できません。',
    noSchedules: 'スケジュールタスクはありません。',
    channelDisabled: 'チャネルは無効です',
    searchEvents: 'イベントトリガーを検索',
    eventsTitle: 'イベントトリガー',
    eventsHint:
      'グループへの参加など、チャネルのメッセージ以外のイベントを処理させます。',
    addEventTrigger: 'イベントトリガーを追加',
    eventsNeedAgent:
      'メッセージ以外のイベントを処理できるのは Agent だけです。チャットを使っています。',
    eventsNeedChannel:
      '先にチャネルを追加してください。業務システムのワークベンチはメッセージしか送りません。',
    noEventTriggers: 'イベントトリガーはありません。',
    enableTrigger: '{{name}} を有効にする',
    removeTrigger: '{{name}} を削除',
    triggerAdded: 'イベントトリガーを追加しました',
    triggerRemoved: 'イベントトリガーを削除しました',
    addEventTriggerDescription:
      'チャネルと、そのプラットフォームのイベントを選んでください。',
    triggerChannel: 'チャネル',
    selectListenerChannel: '購読を表示するチャネルを選択',
    triggerEvent: 'イベント',
    chooseEvent: 'イベントを選択',
    triggerOptionsChanged:
      'チャネルまたはイベントが変更されました。最新のトリガー一覧を確認してください。',
    noEventsToAdd: 'このチャネルには追加できるイベントがありません。',
    eventsPersonaHint:
      'このイベントの扱い方は「編成」タブのペルソナに書いてください。',
    addEventTriggerSubmit: '追加',
    sessionChannel: 'チャネル',
    attachMovesFrom:
      'メッセージは現在次の宛先に渡されています。ここへ移ります：',
    attachTargetEmployee: 'デジタル社員{{names}}',
    deleteKeepsSharedChannels:
      'チャネル（{{count}} 件）は残します。設定を共有しているため、他のデジタル社員の応答にも使われている可能性があります。',
    deleteKeepsBusyChannels:
      '{{names}}はほかの対象にも使われている（ほかのルート、プラグイン、スケジュール）ため、残します。',
    deleteChannelBusy:
      'ほかの対象にも使われている（ほかのルート、プラグイン、または別のプロセッサーを実行するスケジュール）ため、ここでは削除できません。先にこのデジタル社員から外すか、詳細設定のボットページで対応してください。',
    deleteSchedules:
      '次のスケジュールタスクは削除するものを使っているため、一緒に削除します：',
    deleteSchedulesUnchecked:
      'これを使っているスケジュールタスクを確認できませんでした。',
    schedulesNotDeleted:
      '一部のスケジュールタスクを削除できなかったため、それらが使うものは残しました',
    connectionLoadFailed: '接続設定を読み込めませんでした。',
    noWorkflowSubscriptions:
      'このチャネルには購読中のワークフローがありません。',
    createWorkflow: 'ワークフローを作成',
    guide: {
      title: 'デジタル社員を設定',
      description:
        'デジタル社員を作成し、役割、モデル、ナレッジ、ツールを設定して、利用できる従業員を決めます。',
    },
  },
  models: {
    deleteProvider: 'プロバイダーを削除',
  },
  alerts: {
    windowMinutes: '{{rule}}：時間枠（分）',
    failureThreshold: '{{rule}}：失敗回数',
  },
  chatPreview: {
    empty: 'メッセージを送って、どう応答するか確かめましょう。',
    starters: '依頼の例',
    message: 'メッセージ',
    placeholder: 'メッセージを入力（Enter で送信、Shift+Enter で改行）',
    send: '送信',
    stop: '停止',
    clear: '会話をクリア',
    thinking: '応答中',
  },
};
