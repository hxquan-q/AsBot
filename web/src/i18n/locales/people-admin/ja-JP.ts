// AsBot: the Members and people and the Roles and permissions pages.
export default {
  title: 'メンバーと担当者',
  description: '部署ごとに担当者を確認し、詳細で部署とロールを変更します',
  noPermission: 'メンバーと担当者を表示する権限がありません。',
  tabs: {
    people: '業務担当者',
    members: '管理メンバー',
    usage: '利用状況',
    activity: '利用履歴',
  },
  departments: {
    heading: '部署',
    all: 'すべての担当者',
    unassigned: '部署未設定',
    manage: '部署を管理',
    filterLabel: '部署で担当者を絞り込む',
  },
  list: {
    roles: 'ロール',
    bots: 'ロールで許可されたデジタル社員',
    open: '{{name}} の詳細を開く',
  },
  person: {
    back: 'メンバーと担当者',
    notFound: 'この担当者は存在しません。削除された可能性があります。',
    accountActions: 'アカウント操作',
    departmentTitle: '部署',
    departmentHint:
      '部署はグループ分け・絞り込み・集計にのみ使います。部署を変えてもロールや利用できるデジタル社員は変わりません。',
    departmentSaved: '部署を保存しました。',
    rolesTitle: 'ロール',
    rolesHint:
      '担当者が使えるデジタル社員はロールだけで決まります。ロールを選んで保存してください。デジタル社員を個人に直接付与することはできません。',
    rolesSaved: 'ロールを保存しました。',
    grants: '付与：{{bots}}',
    grantsNone: 'デジタル社員を付与しません',
    noRolesYet: 'ロールはまだありません。「ロールと権限」で作成できます。',
    gains: '保存後に使えるようになる：{{bots}}',
    losses: '保存後にロール経由で使えなくなる：{{bots}}',
    lossesHint:
      'ログインしたすべてのユーザーに公開されているデジタル社員は引き続き使えます。',
    effectiveTitle: '有効な権限',
    effectiveHint:
      '保存済みのロールから算出します。ログインしたすべてのユーザーに公開されているデジタル社員は誰でも使えるため、ここには表示しません。',
    effectiveEmpty: '保存済みのロールはデジタル社員を付与していません。',
    fromRoles: '付与元：{{roles}}',
  },
  unsaved: {
    badge: '未保存',
    title: '未保存の変更を破棄しますか？',
    description: '変更はまだ保存されていません。移動すると失われます。',
    discard: '変更を破棄',
    keep: '編集を続ける',
  },
  members: {
    intro:
      '管理メンバーは管理画面にログインします。各メンバーにはワークスペースのロールが一つあり、できる管理操作を決めます。管理メンバーは部署に属しません。',
    name: 'メンバー',
    role: 'ワークスペースのロール',
    joined: '参加日時',
    invite: 'メンバーを招待',
    manageHint:
      'メンバーのワークスペースのロールの変更やメンバーの削除は「メンバーと担当者」で行います。',
    empty: '管理メンバーはまだいません。',
    loadError: '管理メンバーの読み込みに失敗しました',
    notFound: 'このメンバーは存在しません。削除された可能性があります。',
    roleHint:
      'ワークスペースのロールは、このメンバーが管理画面でできる操作を決めます。所有者は譲渡できません。',
    ownerLocked: '所有者のロールは変更できません。',
    noUpdatePermission: 'メンバーのロールを変更する権限がありません。',
    removeTitle: '{{name}} を削除しますか？',
    removeDescription:
      '削除すると、このメンバーはこのワークスペースの管理画面にログインできなくなります。',
    permissionsHint: '保存済みのワークスペースのロールから表示します。',
    gains: '保存後に追加：{{permissions}}',
    losses: '保存後に失う：{{permissions}}',
  },
  roles: {
    title: 'ロールと権限',
    description:
      'ロールは、業務担当者が使えるデジタル社員と、管理メンバーができる管理操作を決めます',
    noPermission: 'ロールと権限を表示する権限がありません。',
    businessTitle: 'デジタル社員の利用ロール',
    businessHint:
      '業務担当者に割り当てます。担当者は複数のロールを持てて、それらが付与するすべてのデジタル社員を使えます。',
    businessEmpty:
      'ロールはまだありません。ロールを作成し、付与するデジタル社員を選んでから担当者に割り当ててください。',
    workspaceTitle: '管理ロール',
    workspaceHint:
      'システム組み込みの 5 つのロールで、管理メンバーに一つずつ割り当てます。権限はシステムが定義します。',
    holders: 'ロール保有者数',
    grantedBots: '付与するデジタル社員',
    permissionCount: '{{n}} 件の権限',
    notAssignable: '割り当て不可',
    open: 'ロール {{name}} を開く',
    back: 'ロールと権限',
    notFound: 'このロールは存在しません。',
    permissionsTitle: '権限',
    botModule: 'デジタル社員の利用',
    botModuleHint:
      'このロールが付与するデジタル社員を選びます。保存すると、このロールを持つ担当者に反映されます。',
    botsSaved: '付与するデジタル社員を保存しました。',
    affects: '影響を受けるロール保有者数：{{n}}',
    holdersTitle: '割り当て済みのメンバー',
    holdersHint:
      'このロールを外しても、他のロールが同じデジタル社員を付与している場合や、そのデジタル社員がログインしたすべてのユーザーに公開されている場合は引き続き使えます。',
    holdersEmpty: 'このロールを持つ担当者はまだいません。',
    readOnly: 'システム組み込みのロールで、権限は変更できません。',
    workspaceHoldersHint:
      'メンバーのワークスペースのロールはメンバーの詳細で変更します。',
    matrixUnavailable: '権限の詳細は現在利用できません。',
    granted: '付与済み',
    notGranted: '未付与',
  },
  module: {
    workspace: 'ワークスペース',
    member: 'メンバーと担当者',
    resource: 'リソース',
    runtime: '実行',
    provider_secret: 'モデルの認証情報',
    api_key: 'API キー',
    audit: '監査',
    data: 'データ',
    billing_link: '課金',
  },
  permission: {
    workspace: {
      view: 'ワークスペースを表示',
      update: 'ワークスペースの設定を変更',
      delete: 'ワークスペースを削除',
    },
    member: {
      view: '管理メンバーを表示',
      invite: 'メンバーを招待し、業務担当者・部署・ロールを管理',
      update_role: '管理メンバーのロールを変更',
      remove: '管理メンバーを削除',
    },
    resource: {
      view: 'デジタル社員・プロセッサーなどのリソースを表示',
      manage: 'リソースを作成・変更',
    },
    runtime: {
      operate: '実行・デバッグ・停止',
    },
    provider_secret: {
      manage: 'モデルの認証情報を管理',
    },
    api_key: {
      manage: 'API キーを管理',
    },
    audit: {
      view: '監査ログと操作記録を表示',
    },
    data: {
      export: 'データをエクスポート',
    },
    billing_link: {
      manage: '課金の連携を管理',
    },
  },
};
