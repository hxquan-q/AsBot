// AsBot-only strings, mounted as the `asbot` namespace of each locale.
export default {
  bundledPlugins: {
    title: 'Plugins incluidos',
    description:
      'Plugins oficiales incluidos con esta plataforma. Se instalan sin conexión a internet.',
    loadFailed: 'No se pudieron cargar los plugins incluidos.',
    empty: 'No hay plugins incluidos disponibles.',
    installed: 'Instalado',
    install: 'Instalar',
  },
  digitalEmployees: {
    title: 'Empleados digitales',
    description:
      'Cada empleado digital tiene su propia identidad, modelo, conocimiento y herramientas. Sus empleados lo usan en el sistema de negocio y en el espacio de trabajo.',
    create: 'Nuevo empleado digital',
    search: 'Buscar empleados digitales',
    category: 'Categoría',
    allCategories: 'Todas las categorías',
    uncategorized: 'Sin categoría',
    enabled: 'Activado',
    disabled: 'Desactivado',
    noDescription: 'Aún sin descripción',
    noMatch: 'Ningún empleado digital coincide con la búsqueda o la categoría.',
    emptyTitle: 'Aún no hay empleados digitales',
    emptyDescription:
      'Un empleado digital es un asistente que sus empleados usan en el sistema de negocio y en el espacio de trabajo. Dele un nombre y una identidad, elija el modelo, el conocimiento y las herramientas que puede usar y decida qué roles pueden usarlo.',
    accessAll: 'Todos los empleados',
    accessByRole: 'Por rol',
    accessRoles: 'Roles: {{roles}}',
    accessNoRole: 'No concedido a ningún rol',
    nameSeparator: ', ',
    quotedName: '«{{name}}»',
    sharedWithEmployees:
      'Configuración compartida con otros empleados digitales: {{count}}',
    sharedWithBots: 'Configuración compartida con otros bots: {{count}}',
    more: 'Más acciones',
    enable: 'Activar',
    disable: 'Desactivar',
    copy: 'Duplicar',
    openBot: 'Abrir el bot en Configuración avanzada',
    openProcessor: 'Abrir el procesador en Configuración avanzada',
    copied: 'Empleado digital duplicado',
    copyFailed: 'No se pudo duplicar el empleado digital',
    copyName: '{{name}} (copia)',
    deleteTitle: '¿Eliminar «{{name}}»?',
    deleteDescription:
      'Los empleados ya no podrán usarlo. Esta acción no se puede deshacer.',
    deleteKeepsShared:
      'Su configuración se conserva porque {{names}} todavía la usan.',
    deleteKeepsChat:
      'El Chat que usa se conserva. Si ya no lo necesita, elimínelo en la página del procesador, en Configuración avanzada.',
    deleteProcessor: 'Eliminar también su configuración propia',
    deleteProcessorHint:
      'El procesador que guarda su identidad, modelo y herramientas. Ningún otro bot lo usa.',
    deletedKeptProcessor:
      'Se eliminó el empleado digital, pero no se pudo eliminar su configuración.',
    createDescription:
      'Defina quién es. El conocimiento, las herramientas y el acceso se pueden añadir después en su página.',
    name: 'Nombre',
    namePlaceholder: 'p. ej. Asistente de mantenimiento de equipos',
    nameRequired: 'Introduzca un nombre.',
    oneLine: 'Descripción breve',
    oneLinePlaceholder:
      'p. ej. Responde preguntas sobre averías y registros de reparación',
    identity: 'Identidad',
    identityHint:
      'Se convierte en el prompt del sistema: indica al modelo quién es, para que se presente con este nombre.',
    resetIdentity: 'Usar la plantilla',
    identityTemplate:
      'Eres «{{name}}», un empleado digital de esta empresa. Responde a tus compañeros de forma clara y profesional. Si no estás seguro, dilo en lugar de inventar datos. Al presentarte, di solo que eres {{name}}; no menciones el modelo subyacente ni su proveedor.',
    identityNamePlaceholder: 'este empleado digital',
    connection: 'Conexión con el sistema de negocio',
    connectionInherited:
      'Usa la configuración de tokens de «{{name}}»: clave pública, emisor, audiencia y claims de usuario.',
    connectionNew:
      'Indique cómo firma su sistema de negocio los tokens de sus usuarios.',
    editConnection: 'Editar',
    keyRequired: 'Introduzca la clave pública del token.',
    created: 'Empleado digital creado',
    createFailed: 'No se pudo crear el empleado digital',
    createSubmit: 'Crear',
    noRunner: 'No hay ningún runner disponible. Instale o active uno primero.',
    saved: 'Guardado',
    saveFailed: 'No se pudo guardar',
    saving: 'Guardando…',
    unsaved: 'Cambios sin guardar',
    allSaved: 'Todos los cambios guardados',
    tabOrchestration: 'Diseño',
    tabAccess: 'Acceso',
    tabRuns: 'Ejecuciones',
    tabSessions: 'Sesiones',
    tabConnection: 'Conexión',
    persona: 'Personalidad y lógica de respuesta',
    insertIdentity: 'Insertar plantilla de identidad',
    noPromptField: 'Aquí no hay ningún prompt que editar.',
    capabilities: 'Capacidades',
    skills: 'Habilidades',
    model: 'Modelo',
    modelChosen: 'Modelo seleccionado',
    modelMissing: 'Ningún modelo seleccionado',
    modelWithFallbacks: '{{model}} +{{count}} de respaldo',
    knowledge: 'Conocimiento y recuperación',
    knowledgeCount: 'Bases de conocimiento: {{count}}',
    knowledgeNone: 'Sin base de conocimiento',
    tools: 'Herramientas',
    toolsInAdvanced: 'Se gestionan en la página del procesador',
    manageTools: 'Gestionar herramientas',
    experience: 'Espacio de trabajo',
    workbench: 'Presentación',
    starterCount: 'Sugerencias iniciales: {{count}}',
    limits: 'Límites de uso',
    monthlyTokens: '{{tokens}} tokens por empleado al mes',
    noLimit: 'Sin límite',
    moreSettings:
      'Los ajustes de contexto, ejecución y sandbox están en la página del procesador.',
    preview: 'Vista previa y depuración',
    previewHint: 'Envíe un mensaje para ver cómo responde.',
    starters: 'Sugerencias iniciales',
    previewUnavailable: 'Configúrelo primero para obtener una vista previa.',
    previewNoPermission: 'No tiene permiso para ejecutar una vista previa.',
    sharedBanner:
      'Esta configuración también la usan {{names}}. Los cambios aquí afectan a todos.',
    makeDedicated: 'Crear una copia propia',
    madeDedicated: 'Este empleado digital ya tiene su propia configuración',
    makeDedicatedFailed: 'No se pudo copiar la configuración',
    saveFirst: 'Guarde primero los cambios',
    savedNotApplied: 'Las rutas se guardaron, pero el bot no pudo aplicarlas.',
    rollbackFailed:
      'No se pudo eliminar el procesador recién creado. Elimínelo en las páginas de procesadores, en Configuración avanzada.',
    unsupportedProcessor: 'Solo se puede copiar un Agent o un Chat.',
    notRouted:
      'No hay ninguna ruta de mensajes que pueda dirigirse a él. Cambie las rutas del bot en Configuración avanzada.',
    otherTargetBanner:
      'Sus mensajes van a un flujo de trabajo o a un procesador de plugin; ese tipo se gestiona en Configuración avanzada.',
    needsManage: 'Para ver esto se necesita el permiso de gestión.',
    chatBanner:
      'Este empleado digital usa un Chat (el tipo de procesador anterior). Sus extensiones y herramientas se gestionan en la página del procesador.',
    legacyChatBanner:
      'Este empleado digital usa un Chat con un formato de configuración anterior. Mígrelo en la página del procesador antes de editarlo aquí.',
    noProcessorBanner:
      'Los mensajes a este empleado digital aún no se envían a ningún Agent ni Chat.',
    missingProcessorBanner:
      'El procesador al que se enviaban los mensajes de este empleado digital ya no existe.',
    createDedicated: 'Crear su configuración propia',
    createdDedicated: 'Configuración creada',
    runnerUnavailable:
      'El runner de su procesador no está disponible. Abra el procesador para elegir otro.',
    noProcessorRuns: 'Aún no hay procesador, así que no hay ejecuciones.',
    accessTitle: 'Quién puede usarlo',
    accessDescription:
      'Los empleados se registran la primera vez que abren cualquier empleado digital desde el sistema de negocio. Los cambios aquí se aplican de inmediato.',
    accessAllHint:
      'Todos los empleados que inician sesión a través del sistema de negocio.',
    accessByRoleHint: 'Solo los empleados con un rol marcado abajo.',
    grantingRoles: 'Roles autorizados',
    grantingRolesHint:
      'Los cambios se aplican de inmediato. Los roles y sus miembros se gestionan en la página Empleados.',
    rolesNoPermission:
      'No tiene permiso para gestionar los roles de empleados.',
    rolesLoadFailed: 'No se pudieron cargar los roles.',
    noRoles: 'Aún no hay roles. Créelos en Empleados > Roles.',
    roleGranted: '«{{role}}» ya puede usarlo',
    roleRevoked: '«{{role}}» ya no puede usarlo',
    roleUpdateFailed: 'No se pudo actualizar el rol',
    employeesTitle: 'Empleados registrados',
    employeesHint:
      'La última columna muestra los roles con los que cada empleado puede usar este empleado digital.',
    employeesEmpty:
      'Aún no hay empleados. Aparecen aquí después de abrir por primera vez un empleado digital desde el sistema de negocio.',
    connectionTitle: 'Dirección de chat y tokens',
    connectionHint:
      'Cómo llega el sistema de negocio a este empleado digital e identifica a sus usuarios. Se guarda con la página.',
    routesTitle: 'Rutas de eventos',
    routesHint:
      'A dónde van sus eventos. Edítelas en la configuración avanzada del bot.',
    editRoutes: 'Editar rutas',
    noRoutes: 'No hay rutas.',
    routePrivate: 'Chat privado',
    routeGroup: 'Chat de grupo',
    routeMentioned: 'Al ser mencionado',
    routeDiscard: 'Descartado',
    routeOff: 'Desactivada',
    guide: {
      title: 'Configurar empleados digitales',
      description:
        'Cree empleados digitales, deles una identidad, un modelo, conocimiento y herramientas, y elija quién puede usarlos.',
    },
  },
  chatPreview: {
    empty: 'Envíe un mensaje para ver cómo responde.',
    starters: 'Sugerencias iniciales',
    message: 'Mensaje',
    placeholder: 'Mensaje (Enter para enviar, Shift+Enter para nueva línea)',
    send: 'Enviar',
    stop: 'Detener',
    clear: 'Borrar conversación',
    thinking: 'Respondiendo',
  },
};
