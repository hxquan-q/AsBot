// AsBot: the Members and people and the Roles and permissions pages.
export default {
  title: 'Members and people',
  description:
    'See people by department and change their department and roles in their details',
  noPermission: 'You do not have permission to view members and people.',
  tabs: {
    people: 'Business people',
    members: 'Admin members',
    usage: 'Usage',
    activity: 'Activity',
  },
  departments: {
    heading: 'Departments',
    all: 'All people',
    unassigned: 'No department',
    manage: 'Manage departments',
    filterLabel: 'Filter people by department',
  },
  list: {
    roles: 'Roles',
    bots: 'Digital employees',
    open: 'Open the details of {{name}}',
  },
  person: {
    back: 'Members and people',
    notFound: 'This person no longer exists.',
    accountActions: 'Account',
    departmentTitle: 'Department',
    departmentHint:
      'Departments only group, filter and count people. Changing one changes neither the roles nor the digital employees the person may use.',
    departmentSaved: 'Department saved.',
    rolesTitle: 'Roles',
    rolesHint:
      'Roles alone decide which digital employees a person may use. Tick the roles and save; a digital employee cannot be granted to one person directly.',
    rolesSaved: 'Roles saved.',
    grants: 'Grants: {{bots}}',
    grantsNone: 'Grants no digital employees',
    noRolesYet: 'No roles yet. Create one under Roles and permissions.',
    gains: 'Usable after saving: {{bots}}',
    losses: 'No longer granted by a role after saving: {{bots}}',
    lossesHint: 'Those open to every signed-in user stay usable.',
    effectiveTitle: 'Effective permissions',
    effectiveHint:
      'From the saved roles. Digital employees open to every signed-in user are usable by everyone and are not listed here.',
    effectiveEmpty: 'The saved roles grant no digital employees.',
    fromRoles: 'From: {{roles}}',
  },
  unsaved: {
    badge: 'Unsaved',
    title: 'Discard unsaved changes?',
    description:
      'Your changes are not saved yet and will be lost if you leave.',
    discard: 'Discard changes',
    keep: 'Keep editing',
  },
  members: {
    intro:
      'Admin members sign in to the administration. Each has one Workspace role that decides what they may manage. Admin members do not belong to departments.',
    name: 'Member',
    role: 'Workspace role',
    joined: 'Joined',
    invite: 'Invite member',
    manageHint:
      'Change the Workspace role of a member, or remove a member, in Members and people.',
    empty: 'No admin members yet.',
    loadError: 'Failed to load admin members',
    notFound: 'This member no longer exists.',
    roleHint:
      'The Workspace role decides what this member may do in the administration. Ownership cannot be transferred.',
    ownerLocked: "The owner's role cannot be changed.",
    noUpdatePermission: 'You do not have permission to change member roles.',
    removeTitle: 'Remove {{name}}?',
    removeDescription:
      'Once removed, this member can no longer sign in to the administration of this Workspace.',
    permissionsHint: 'From the saved Workspace role.',
    gains: 'Gained after saving: {{permissions}}',
    losses: 'Lost after saving: {{permissions}}',
  },
  roles: {
    title: 'Roles and permissions',
    description:
      'Roles decide which digital employees business people may use and what admin members may manage',
    noPermission: 'You do not have permission to view roles and permissions.',
    businessTitle: 'Digital employee roles',
    businessHint:
      'Given to business people. A person may hold several roles and may use every digital employee they grant.',
    businessEmpty:
      'No roles yet. Create a role, choose the digital employees it grants, then give it to people.',
    workspaceTitle: 'Administration roles',
    workspaceHint:
      'The five built-in roles, one for each admin member. The system defines their permissions.',
    holders: 'Role holders',
    grantedBots: 'Granted digital employees',
    permissionCount: '{{n}} permissions',
    notAssignable: 'Not assignable',
    open: 'Open the role {{name}}',
    back: 'Roles and permissions',
    notFound: 'This role no longer exists.',
    permissionsTitle: 'Permissions',
    botModule: 'Digital employee use',
    botModuleHint:
      'Tick the digital employees this role grants. Saving applies them to everyone holding the role.',
    botsSaved: 'Granted digital employees saved.',
    affects: 'Role holders affected: {{n}}',
    holdersTitle: 'Assigned members',
    holdersHint:
      'Someone who loses this role still uses a digital employee that another of their roles grants or that is open to every signed-in user.',
    holdersEmpty: 'Nobody holds this role yet.',
    readOnly: 'A built-in role; its permissions cannot be changed.',
    workspaceHoldersHint:
      "Change a member's Workspace role in the member's details.",
    matrixUnavailable: 'Permission details are unavailable.',
    granted: 'granted',
    notGranted: 'not granted',
  },
  module: {
    workspace: 'Workspace',
    member: 'Members and people',
    resource: 'Resources',
    runtime: 'Runs',
    provider_secret: 'Model credentials',
    api_key: 'API keys',
    audit: 'Audit',
    data: 'Data',
    billing_link: 'Billing',
  },
  permission: {
    workspace: {
      view: 'View the Workspace',
      update: 'Change Workspace settings',
      delete: 'Delete the Workspace',
    },
    member: {
      view: 'View admin members',
      invite:
        'Invite members and manage business people, departments and roles',
      update_role: 'Change the roles of admin members',
      remove: 'Remove admin members',
    },
    resource: {
      view: 'View digital employees, processors and other resources',
      manage: 'Create and change resources',
    },
    runtime: {
      operate: 'Run, debug and stop',
    },
    provider_secret: {
      manage: 'Manage model credentials',
    },
    api_key: {
      manage: 'Manage API keys',
    },
    audit: {
      view: 'View audit and operation logs',
    },
    data: {
      export: 'Export data',
    },
    billing_link: {
      manage: 'Manage the billing link',
    },
  },
};
