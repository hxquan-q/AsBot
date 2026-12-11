// AsBot: the Members and people and the Roles and permissions pages.
export default {
  title: '成員與人員',
  description: '依部門查看人員，在詳情中調整部門和角色',
  noPermission: '你沒有查看成員與人員的權限。',
  tabs: {
    people: '業務人員',
    members: '後台成員',
    usage: '用量',
    activity: '使用紀錄',
  },
  departments: {
    heading: '部門',
    all: '全部人員',
    unassigned: '未分配部門',
    manage: '管理部門',
    filterLabel: '依部門篩選人員',
  },
  list: {
    roles: '角色',
    bots: '角色授權的數位員工',
    open: '查看 {{name}} 的詳情',
  },
  person: {
    back: '成員與人員',
    notFound: '找不到這位人員，可能已被刪除。',
    accountActions: '帳號操作',
    departmentTitle: '部門',
    departmentHint:
      '部門只用於分組、篩選和統計。調整部門不會改變角色，也不會改變可用的數位員工。',
    departmentSaved: '部門已儲存。',
    rolesTitle: '角色',
    rolesHint:
      '人員能使用哪些數位員工只由角色決定。勾選角色後儲存，數位員工不能單獨授予某個人。',
    rolesSaved: '角色已儲存。',
    grants: '授權：{{bots}}',
    grantsNone: '未授權數位員工',
    noRolesYet: '還沒有角色，可以到「角色與權限」中新建。',
    gains: '儲存後新增可用：{{bots}}',
    losses: '儲存後不再經由角色可用：{{bots}}',
    lossesHint: '其中對所有登入使用者開放的數位員工仍然可以使用。',
    effectiveTitle: '有效權限',
    effectiveHint:
      '依已儲存的角色計算。對所有登入使用者開放的數位員工每個人都能使用，不在這裡列出。',
    effectiveEmpty: '已儲存的角色沒有授權任何數位員工。',
    fromRoles: '來自：{{roles}}',
  },
  unsaved: {
    badge: '尚未儲存',
    title: '放棄未儲存的變更？',
    description: '變更尚未儲存，離開後會遺失。',
    discard: '放棄變更',
    keep: '繼續編輯',
  },
  members: {
    intro:
      '後台成員登入管理後台，每人有一個工作區角色，決定能做哪些管理操作。後台成員不屬於部門。',
    name: '成員',
    role: '工作區角色',
    joined: '加入時間',
    invite: '邀請成員',
    manageHint: '在「成員與人員」中修改成員的工作區角色或移除成員。',
    empty: '還沒有後台成員。',
    loadError: '載入後台成員失敗',
    notFound: '找不到這位成員，可能已被移除。',
    roleHint: '工作區角色決定這位成員在管理後台能做的操作。擁有者不能轉讓。',
    ownerLocked: '擁有者的角色不能修改。',
    noUpdatePermission: '你沒有修改成員角色的權限。',
    removeTitle: '移除 {{name}}？',
    removeDescription: '移除後，這位成員不能再登入這個工作區的管理後台。',
    permissionsHint: '依已儲存的工作區角色列出。',
    gains: '儲存後增加：{{permissions}}',
    losses: '儲存後失去：{{permissions}}',
  },
  roles: {
    title: '角色與權限',
    description:
      '角色決定業務人員能使用哪些數位員工，以及後台成員能做哪些管理操作',
    noPermission: '你沒有查看角色與權限的權限。',
    businessTitle: '數位員工使用角色',
    businessHint:
      '分配給業務人員。一位人員可以有多個角色，能使用這些角色授權的全部數位員工。',
    businessEmpty:
      '還沒有角色。新建一個角色，選擇它授權的數位員工，再分配給人員。',
    workspaceTitle: '後台管理角色',
    workspaceHint:
      '系統內建的五個角色，分配給後台成員，每人一個。權限點由系統定義。',
    holders: '角色持有人數',
    grantedBots: '授權的數位員工',
    permissionCount: '{{n}} 項權限',
    notAssignable: '不可分配',
    open: '查看角色 {{name}}',
    back: '角色與權限',
    notFound: '這個角色已不存在。',
    permissionsTitle: '權限點',
    botModule: '數位員工使用',
    botModuleHint:
      '勾選這個角色授權的數位員工，儲存後對持有這個角色的人員生效。',
    botsSaved: '授權的數位員工已儲存。',
    affects: '儲存後影響的角色持有人數：{{n}}',
    holdersTitle: '已分配成員',
    holdersHint:
      '撤銷角色後，若人員的其他角色也授權了同一數位員工，或該數位員工對所有登入使用者開放，人員仍可使用。',
    holdersEmpty: '還沒有人員持有這個角色。',
    readOnly: '系統內建角色，權限點不能修改。',
    workspaceHoldersHint: '在成員詳情中修改成員的工作區角色。',
    matrixUnavailable: '權限明細暫不可用。',
    granted: '已授予',
    notGranted: '未授予',
  },
  module: {
    workspace: '工作區',
    member: '成員與人員',
    resource: '資源',
    runtime: '執行',
    provider_secret: '模型憑證',
    api_key: 'API 金鑰',
    audit: '稽核',
    data: '資料',
    billing_link: '計費',
  },
  permission: {
    workspace: {
      view: '查看工作區',
      update: '修改工作區設定',
      delete: '刪除工作區',
    },
    member: {
      view: '查看後台成員',
      invite: '邀請成員，管理業務人員、部門和角色',
      update_role: '修改後台成員的角色',
      remove: '移除後台成員',
    },
    resource: {
      view: '查看數位員工、處理器等資源',
      manage: '新建和修改資源',
    },
    runtime: {
      operate: '執行、偵錯和停止',
    },
    provider_secret: {
      manage: '管理模型憑證',
    },
    api_key: {
      manage: '管理 API 金鑰',
    },
    audit: {
      view: '查看稽核和操作紀錄',
    },
    data: {
      export: '匯出資料',
    },
    billing_link: {
      manage: '管理計費綁定',
    },
  },
};
