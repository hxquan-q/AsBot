// AsBot: the Members and people and the Roles and permissions pages.
export default {
  title: '成员与人员',
  description: '按部门查看人员，在详情里调整部门和角色',
  noPermission: '你没有查看成员与人员的权限。',
  tabs: {
    people: '业务人员',
    members: '后台成员',
    usage: '用量',
    activity: '使用记录',
  },
  departments: {
    heading: '部门',
    all: '全部人员',
    unassigned: '未分配部门',
    manage: '管理部门',
    filterLabel: '按部门筛选人员',
  },
  list: {
    roles: '角色',
    bots: '角色授权的数字员工',
    open: '查看 {{name}} 的详情',
  },
  person: {
    back: '成员与人员',
    notFound: '找不到这位人员，可能已被删除。',
    accountActions: '账号操作',
    departmentTitle: '部门',
    departmentHint:
      '部门只用于分组、筛选和统计。调整部门不会改变角色，也不会改变可用的数字员工。',
    departmentSaved: '部门已保存。',
    rolesTitle: '角色',
    rolesHint:
      '人员能使用哪些数字员工只由角色决定。勾选角色后保存，数字员工不能单独授予某个人。',
    rolesSaved: '角色已保存。',
    grants: '授权：{{bots}}',
    grantsNone: '未授权数字员工',
    noRolesYet: '还没有角色，可以到“角色与权限”里新建。',
    gains: '保存后新增可用：{{bots}}',
    losses: '保存后不再经由角色可用：{{bots}}',
    lossesHint: '其中对所有登录用户开放的数字员工仍然可以使用。',
    effectiveTitle: '有效权限',
    effectiveHint:
      '按已保存的角色计算。对所有登录用户开放的数字员工每个人都能使用，不在这里列出。',
    effectiveEmpty: '已保存的角色没有授权任何数字员工。',
    fromRoles: '来自：{{roles}}',
  },
  unsaved: {
    badge: '未保存',
    title: '放弃未保存的修改？',
    description: '修改还没有保存，离开后会丢失。',
    discard: '放弃修改',
    keep: '继续编辑',
  },
  members: {
    intro:
      '后台成员登录管理后台，每人有一个工作区角色，决定能做哪些管理操作。后台成员不属于部门。',
    name: '成员',
    role: '工作区角色',
    joined: '加入时间',
    invite: '邀请成员',
    manageHint: '在「成员与人员」中修改成员的工作区角色或移除成员。',
    empty: '还没有后台成员。',
    loadError: '加载后台成员失败',
    notFound: '找不到这位成员，可能已被移除。',
    roleHint: '工作区角色决定这位成员在管理后台能做的操作。所有者不能转让。',
    ownerLocked: '所有者的角色不能修改。',
    noUpdatePermission: '你没有修改成员角色的权限。',
    removeTitle: '移除 {{name}}？',
    removeDescription: '移除后，这位成员不能再登录这个工作区的管理后台。',
    permissionsHint: '按已保存的工作区角色列出。',
    gains: '保存后增加：{{permissions}}',
    losses: '保存后失去：{{permissions}}',
  },
  roles: {
    title: '角色与权限',
    description:
      '角色决定业务人员能使用哪些数字员工，以及后台成员能做哪些管理操作',
    noPermission: '你没有查看角色与权限的权限。',
    businessTitle: '数字员工使用角色',
    businessHint:
      '分给业务人员。一位人员可以有多个角色，能使用这些角色授权的全部数字员工。',
    businessEmpty:
      '还没有角色。新建一个角色，选择它授权的数字员工，再分给人员。',
    workspaceTitle: '后台管理角色',
    workspaceHint:
      '系统内置的五个角色，分给后台成员，每人一个。权限点由系统定义。',
    holders: '角色持有人数',
    grantedBots: '授权的数字员工',
    permissionCount: '{{n}} 项权限',
    notAssignable: '不可分配',
    open: '查看角色 {{name}}',
    back: '角色与权限',
    notFound: '这个角色已不存在。',
    permissionsTitle: '权限点',
    botModule: '数字员工使用',
    botModuleHint:
      '勾选这个角色授权的数字员工，保存后对持有这个角色的人员生效。',
    botsSaved: '授权的数字员工已保存。',
    affects: '保存后影响的角色持有人数：{{n}}',
    holdersTitle: '已分配成员',
    holdersHint:
      '撤销角色后，若人员的其他角色也授权了同一数字员工，或该数字员工对所有登录用户开放，人员仍可使用。',
    holdersEmpty: '还没有人员持有这个角色。',
    readOnly: '系统内置角色，权限点不能修改。',
    workspaceHoldersHint: '在成员详情里修改成员的工作区角色。',
    matrixUnavailable: '权限明细暂不可用。',
    granted: '已授予',
    notGranted: '未授予',
  },
  module: {
    workspace: '工作区',
    member: '成员与人员',
    resource: '资源',
    runtime: '运行',
    provider_secret: '模型凭证',
    api_key: 'API 密钥',
    audit: '审计',
    data: '数据',
    billing_link: '计费',
  },
  permission: {
    workspace: {
      view: '查看工作区',
      update: '修改工作区设置',
      delete: '删除工作区',
    },
    member: {
      view: '查看后台成员',
      invite: '邀请成员，管理业务人员、部门和角色',
      update_role: '修改后台成员的角色',
      remove: '移除后台成员',
    },
    resource: {
      view: '查看数字员工、处理器等资源',
      manage: '新建和修改资源',
    },
    runtime: {
      operate: '运行、调试和停止',
    },
    provider_secret: {
      manage: '管理模型凭证',
    },
    api_key: {
      manage: '管理 API 密钥',
    },
    audit: {
      view: '查看审计和操作记录',
    },
    data: {
      export: '导出数据',
    },
    billing_link: {
      manage: '管理计费绑定',
    },
  },
};
