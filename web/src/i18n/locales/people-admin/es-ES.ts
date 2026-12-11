// AsBot: the Members and people and the Roles and permissions pages.
export default {
  title: 'Miembros y personas',
  description:
    'Consulta las personas por departamento y cambia su departamento y sus roles en el detalle',
  noPermission: 'No tienes permiso para ver los miembros y las personas.',
  tabs: {
    people: 'Personas de negocio',
    members: 'Miembros de administración',
    usage: 'Uso',
    activity: 'Actividad',
  },
  departments: {
    heading: 'Departamentos',
    all: 'Todas las personas',
    unassigned: 'Sin departamento',
    manage: 'Gestionar departamentos',
    filterLabel: 'Filtrar personas por departamento',
  },
  list: {
    roles: 'Roles',
    bots: 'Concedidos por roles',
    open: 'Abrir el detalle de {{name}}',
  },
  person: {
    back: 'Miembros y personas',
    notFound: 'Esta persona ya no existe.',
    accountActions: 'Cuenta',
    departmentTitle: 'Departamento',
    departmentHint:
      'Los departamentos solo agrupan, filtran y cuentan a las personas. Cambiarlo no cambia los roles ni los empleados digitales que la persona puede usar.',
    departmentSaved: 'Departamento guardado.',
    rolesTitle: 'Roles',
    rolesHint:
      'Solo los roles deciden qué empleados digitales puede usar una persona. Marca los roles y guarda; un empleado digital no se puede conceder a una persona directamente.',
    rolesSaved: 'Roles guardados.',
    grants: 'Concede: {{bots}}',
    grantsNone: 'No concede empleados digitales',
    noRolesYet: 'Aún no hay roles. Crea uno en Roles y permisos.',
    gains: 'Disponibles al guardar: {{bots}}',
    losses: 'Ningún rol los concederá al guardar: {{bots}}',
    lossesHint:
      'Los abiertos a todos los usuarios con sesión iniciada se pueden seguir usando.',
    effectiveTitle: 'Permisos efectivos',
    effectiveHint:
      'Según los roles guardados. Los empleados digitales abiertos a todos los usuarios con sesión iniciada los puede usar cualquiera y no se listan aquí.',
    effectiveEmpty: 'Los roles guardados no conceden ningún empleado digital.',
    fromRoles: 'Por: {{roles}}',
  },
  unsaved: {
    badge: 'Sin guardar',
    title: '¿Descartar los cambios sin guardar?',
    description: 'Los cambios aún no se han guardado y se perderán si sales.',
    discard: 'Descartar cambios',
    keep: 'Seguir editando',
  },
  members: {
    intro:
      'Los miembros de administración inician sesión en la administración. Cada uno tiene un rol del espacio de trabajo que decide qué puede gestionar. No pertenecen a departamentos.',
    name: 'Miembro',
    role: 'Rol del espacio de trabajo',
    joined: 'Se unió',
    invite: 'Invitar miembro',
    manageHint:
      'Cambie el rol del espacio de trabajo de un miembro, o quite un miembro, en Miembros y personas.',
    empty: 'Aún no hay miembros de administración.',
    loadError: 'No se pudieron cargar los miembros de administración',
    notFound: 'Este miembro ya no existe.',
    roleHint:
      'El rol del espacio de trabajo decide qué puede hacer este miembro en la administración. La propiedad no se puede transferir.',
    ownerLocked: 'El rol del propietario no se puede cambiar.',
    noUpdatePermission:
      'No tienes permiso para cambiar los roles de los miembros.',
    removeTitle: '¿Quitar a {{name}}?',
    removeDescription:
      'Una vez quitado, este miembro ya no podrá iniciar sesión en la administración de este espacio de trabajo.',
    permissionsHint: 'Según el rol del espacio de trabajo guardado.',
    gains: 'Se añaden al guardar: {{permissions}}',
    losses: 'Se pierden al guardar: {{permissions}}',
  },
  roles: {
    title: 'Roles y permisos',
    description:
      'Los roles deciden qué empleados digitales pueden usar las personas de negocio y qué pueden gestionar los miembros de administración',
    noPermission: 'No tienes permiso para ver los roles y permisos.',
    businessTitle: 'Roles de uso de empleados digitales',
    businessHint:
      'Se asignan a las personas de negocio. Una persona puede tener varios roles y usar todos los empleados digitales que conceden.',
    businessEmpty:
      'Aún no hay roles. Crea un rol, elige los empleados digitales que concede y asígnalo a las personas.',
    workspaceTitle: 'Roles de administración',
    workspaceHint:
      'Los cinco roles integrados, uno por miembro de administración. El sistema define sus permisos.',
    holders: 'Titulares del rol',
    grantedBots: 'Empleados digitales concedidos',
    permissionCount: '{{n}} permisos',
    notAssignable: 'No asignable',
    open: 'Abrir el rol {{name}}',
    back: 'Roles y permisos',
    notFound: 'Este rol ya no existe.',
    permissionsTitle: 'Permisos',
    botModule: 'Uso de empleados digitales',
    botModuleHint:
      'Marca los empleados digitales que concede este rol. Al guardar se aplican a todas las personas que lo tienen.',
    botsSaved: 'Empleados digitales concedidos guardados.',
    affects: 'Titulares del rol afectados: {{n}}',
    holdersTitle: 'Miembros asignados',
    holdersHint:
      'Quien pierde este rol sigue usando un empleado digital que concede otro de sus roles o que está abierto a todos los usuarios con sesión iniciada.',
    holdersEmpty: 'Nadie tiene este rol todavía.',
    readOnly: 'Un rol integrado; sus permisos no se pueden cambiar.',
    workspaceHoldersHint:
      'Cambia el rol del espacio de trabajo de un miembro en su detalle.',
    matrixUnavailable: 'El detalle de permisos no está disponible.',
    granted: 'concedido',
    notGranted: 'no concedido',
  },
  module: {
    workspace: 'Espacio de trabajo',
    member: 'Miembros y personas',
    resource: 'Recursos',
    runtime: 'Ejecución',
    provider_secret: 'Credenciales de modelos',
    api_key: 'Claves de API',
    audit: 'Auditoría',
    data: 'Datos',
    billing_link: 'Facturación',
  },
  permission: {
    workspace: {
      view: 'Ver el espacio de trabajo',
      update: 'Cambiar la configuración del espacio de trabajo',
      delete: 'Eliminar el espacio de trabajo',
    },
    member: {
      view: 'Ver los miembros de administración',
      invite:
        'Invitar miembros y gestionar personas de negocio, departamentos y roles',
      update_role: 'Cambiar los roles de los miembros de administración',
      remove: 'Quitar miembros de administración',
    },
    resource: {
      view: 'Ver empleados digitales, procesadores y otros recursos',
      manage: 'Crear y cambiar recursos',
    },
    runtime: {
      operate: 'Ejecutar, depurar y detener',
    },
    provider_secret: {
      manage: 'Gestionar las credenciales de modelos',
    },
    api_key: {
      manage: 'Gestionar las claves de API',
    },
    audit: {
      view: 'Ver la auditoría y los registros de operaciones',
    },
    data: {
      export: 'Exportar datos',
    },
    billing_link: {
      manage: 'Gestionar la vinculación de facturación',
    },
  },
};
