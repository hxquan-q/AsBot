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
    update: 'Actualizar a v{{version}}',
    installedVersion: 'v{{version}} instalada',
  },
  digitalEmployees: {
    workflowSubscriptionsCount: 'Suscripciones: {{count}}',
    searchEmployees: 'Buscar por nombre, descripción o canal',
    title: 'Empleados digitales',
    description:
      'Cada empleado digital tiene su propia identidad, modelo, conocimiento y herramientas. Sus empleados lo usan en el sistema de negocio y en el espacio de trabajo.',
    create: 'Nuevo empleado digital',
    uncategorized: 'Sin categoría',
    enabled: 'Activado',
    disabled: 'Desactivado',
    accessAll: 'Todos los empleados',
    accessByRole: 'Por rol',
    accessRoles: 'Roles: {{roles}}',
    accessNoRole: 'No concedido a ningún rol',
    nameSeparator: ', ',
    quotedName: '«{{name}}»',
    sharedWithEmployees:
      'Configuración compartida con otros empleados digitales: {{count}}',
    more: 'Más acciones',
    copy: 'Duplicar',
    saveToOpen: 'Guarda los cambios para abrir {{name}}.',
    keepEditing: 'Seguir editando',
    saveAndContinue: 'Guardar y continuar',
    discardAndReturn: 'Descartar y volver',
    discardBotEdits: '¿Descartar los cambios sin guardar?',
    eligibility: 'Acceso efectivo',
    noAccess: 'Sin acceso',
    openBot: 'Canales y enrutamiento',
    openProcessor: 'Configuración del procesador',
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
    unsaved: 'Cambios sin guardar',
    tabOrchestration: 'Diseño',
    tabAccess: 'Acceso',
    tabRuns: 'Ejecuciones',
    tabSessions: 'Sesiones',
    persona: 'Personalidad y lógica de respuesta',
    insertIdentity: 'Insertar plantilla de identidad',
    tools: 'Herramientas',
    toolsInAdvanced: 'Configurar extensiones y herramientas',
    manageTools: 'Gestionar herramientas',
    workbench: 'Presentación',
    starterCount: 'Sugerencias iniciales: {{count}}',
    limits: 'Límites de uso',
    monthlyTokens: '{{tokens}} tokens por empleado al mes',
    noLimit: 'Sin límite',
    moreSettings:
      'Administra el contexto, la ejecución y el sandbox en la configuración del procesador.',
    preview: 'Vista previa y depuración',
    previewHint: 'Envíe un mensaje para ver cómo responde.',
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
    rolesChanged:
      'El rol ha cambiado. Revisa la lista actualizada antes de cambiar el acceso.',
    rolesLoadFailed: 'No se pudieron cargar los roles.',
    noRoles: 'Aún no hay roles. Créelos en Roles y permisos.',
    roleGranted: '«{{role}}» ya puede usarlo',
    roleRevoked: '«{{role}}» ya no puede usarlo',
    roleUpdateFailed: 'No se pudo actualizar el rol',
    employeesTitle: 'Empleados registrados',
    employeesHint:
      'La columna Acceso efectivo indica quién puede usar este empleado digital y cómo se concede el acceso.',
    employeesEmpty:
      'Aún no hay empleados. Aparecen aquí después de abrir por primera vez un empleado digital desde el sistema de negocio.',
    connectionTitle: 'Dirección de chat y tokens',
    connectionHint:
      'Cómo llega el sistema de negocio a este empleado digital e identifica a sus usuarios. Se guarda con la página.',
    routesTitle: 'Rutas de eventos',
    routesHint: 'Configura el destino de los eventos del canal.',
    editRoutes: 'Editar rutas',
    viewRoutes: 'Ver rutas',
    noRoutes: 'No hay rutas.',
    routePrivate: 'Chat privado',
    routeGroup: 'Chat de grupo',
    routeMentioned: 'Al ser mencionado',
    routeDiscard: 'Descartado',
    routeOff: 'Desactivada',
    loadFailed: 'No se pudieron cargar los empleados digitales.',
    loadingChannelOptions:
      'Cargando las opciones de configuración de los canales…',
    channelOptionsFailed:
      'No se pudieron cargar las opciones de configuración de los canales',
    channelFieldsUnchecked: 'Aún no se han comprobado los campos obligatorios.',
    tabChannels: 'Canales',
    tabTriggers: 'Disparadores',
    tabConnection: 'Conexión del espacio de trabajo',
    sharedShort: 'Configuración compartida',
    channelCount: 'Otros canales: {{count}}',
    triggerCountsLoading: 'Calculando los activadores activos…',
    triggerCountsFailed:
      'No se pudieron contar los activadores activos porque no se cargaron las tareas programadas.',
    activeTriggers: 'Disparadores activos: {{count}}',
    personaHint:
      'Quién es y cómo responde. Cómo atiende los eventos de sus disparadores también va aquí.',
    toolsAndWorkbench: 'Herramientas y espacio de trabajo',
    channelsAccessNotice:
      'El acceso (quién puede usarlo) solo se aplica al espacio de trabajo del sistema de negocio. En otros canales responde a los miembros de los chats de esa plataforma.',
    channelsTitle: 'Canales',
    channelsHint:
      'Donde los empleados lo usan. Todos los canales comparten la misma identidad, modelo, conocimiento y herramientas.',
    attachBot: 'Conectar un canal existente',
    addChannel: 'Añadir canal',
    workbenchChannel: 'Espacio de trabajo del sistema de negocio',
    channelSettings: 'Ajustes',
    enableChannel: 'Activar {{name}}',
    channelMore: 'Más acciones de {{name}}',
    detachChannel: 'Quitar',
    deleteChannel: 'Eliminar canal',
    channelsNeedProcessor:
      'Primero crea su propia configuración; los canales y disparadores llegan a ella.',
    noChannels:
      'Aún no hay otros canales. Añade uno para usarlo en WeCom, Feishu, DingTalk, Telegram y otras plataformas.',
    detachTitle: '¿Quitar «{{name}}» de este empleado digital?',
    detachDescription:
      'Solo se quitan sus rutas hacia este empleado digital. El bot y sus otras rutas se mantienen.',
    deleteChannelTitle: '¿Eliminar el canal «{{name}}»?',
    deleteChannelDescription:
      'Se elimina el bot y esta plataforma ya no podrá usar el empleado digital. No se puede deshacer.',
    defaultChannel: 'Predeterminado',
    channelMissingFields: 'Campos pendientes: {{fields}}',
    fieldSeparator: ', ',
    editEventTrigger: 'Editar disparador: {{name}}',
    channelUnfinished: 'Configuración sin terminar',
    channelDefaultName: '{{employee}} · {{platform}}',
    addChannelProgress: 'Paso {{step}} de 3: {{title}}',
    addChannelStep1: 'Elegir la plataforma',
    addChannelStep2: 'Nombre y credenciales',
    addChannelStep3: 'Terminar la configuración',
    channelName: 'Nombre del canal',
    addChannelCreatesDisabled:
      'El bot se crea desactivado. Sus mensajes privados y los mensajes de grupo que lo mencionan van a este empleado digital. Lo activas en el siguiente paso.',
    addChannelFailed: 'No se pudo añadir el canal',
    addChannelFinishHint:
      'El bot está creado. Termina la configuración en la plataforma con los datos de abajo y luego actívalo.',
    channelSettingsIncomplete:
      'Faltan ajustes obligatorios. Complétalos abajo, o más tarde en los Ajustes del canal.',
    channelEnabled: 'Canal activado',
    channelSetupLoadFailed:
      'Se creó el canal, pero no se pudieron cargar los datos de conexión',
    previousStep: 'Atrás',
    createChannel: 'Crear (desactivado)',
    enableLater: 'Activar más tarde',
    enableChannelNow: 'Activar',
    attachBotDescription:
      'Sus mensajes irán a este empleado digital. Sus rutas de otros eventos no cambian.',
    attachSelectionDescription:
      'Los mensajes de {{channel}} se enviarán a {{employee}}. Las demás rutas de eventos se conservarán.',
    channelPreviewChanged:
      'El canal ha cambiado. Revisa el destino actualizado antes de confirmar.',
    channelNoLongerAvailable: 'Este canal ya no está disponible para conectar.',
    searchExistingChannels: 'Buscar por nombre de canal o plataforma',
    noBotsToAttach: 'No hay otro bot disponible. Añade un canal en su lugar.',
    attachSubmit: 'Usar este bot',
    channelAttached: 'Canal añadido',
    deleteChannels: 'Eliminar también sus canales ({{count}})',
    deleteChannelsHint:
      'Se eliminan sus bots. Si no se marca, se mantienen y siguen respondiendo con su configuración.',
    deleteKeepsUsed:
      'Su configuración se conserva porque otros bots aún dirigen eventos a ella.',
    makeDedicatedChannels:
      'Elige los canales que pasan a la copia. Los demás mantienen la configuración compartida.',
    schedulesTitle: 'Tareas programadas',
    schedulesHint:
      'Tareas que lo ejecutan a horas fijas o hacen que hable en uno de sus canales.',
    addSchedule: 'Nueva tarea programada',
    scheduleName: '{{name}} · tarea programada',
    schedulesChatOnlyChannels:
      'Usa un chat, que solo responde dentro de un chat, así que sus tareas hablan en uno de sus canales.',
    schedulesChatNeedsChannel:
      'Usa un chat, así que sus tareas solo pueden hablar en un canal. Añade un canal primero; el espacio de trabajo del sistema de negocio no admite mensajes iniciados por el bot.',
    noSchedules: 'No hay tareas programadas.',
    channelDisabled: 'Canal desactivado',
    searchEvents: 'Buscar disparadores de eventos',
    eventsTitle: 'Disparadores de eventos',
    eventsHint:
      'Eventos de sus canales distintos de los mensajes, como que alguien se una a un grupo, que atiende.',
    addEventTrigger: 'Añadir disparador de evento',
    eventsNeedAgent:
      'Solo un Agent atiende eventos distintos de los mensajes; este usa un chat.',
    eventsNeedChannel:
      'Añade un canal primero: el espacio de trabajo del sistema de negocio solo envía mensajes.',
    noEventTriggers: 'No hay disparadores de eventos.',
    enableTrigger: 'Activar {{name}}',
    removeTrigger: 'Eliminar {{name}}',
    triggerAdded: 'Disparador de evento añadido',
    triggerRemoved: 'Disparador de evento eliminado',
    addEventTriggerDescription:
      'Elige un canal y uno de los eventos de su plataforma.',
    triggerChannel: 'Canal',
    selectListenerChannel: 'Selecciona un canal para ver sus suscripciones',
    triggerEvent: 'Evento',
    chooseEvent: 'Elige un evento',
    triggerOptionsChanged:
      'El canal o sus eventos han cambiado. Revisa la lista actualizada de disparadores.',
    noEventsToAdd: 'Este canal no tiene otros eventos que pueda entregarle.',
    eventsPersonaHint:
      'Describe cómo debe atender este evento en su personalidad, en la pestaña Diseño.',
    addEventTriggerSubmit: 'Añadir',
    sessionChannel: 'Canal',
    attachMovesFrom: 'Sus mensajes van ahora a lo siguiente; pasarán a este:',
    attachTargetEmployee: 'Empleado digital {{names}}',
    deleteKeepsSharedChannels:
      'Sus canales ({{count}}) se conservan: con la configuración compartida pueden responder también por los otros empleados digitales.',
    deleteKeepsBusyChannels:
      '{{names}} también trabajan para otros destinos (otras rutas, plugins o tareas programadas) y se conservan.',
    deleteChannelBusy:
      'También trabaja para otros destinos (otras rutas, plugins o tareas programadas que ejecutan otro procesador), así que no se puede eliminar aquí. Quítalo primero de este empleado digital o gestiónalo en la página del bot en Configuración avanzada.',
    deleteSchedules:
      'Estas tareas programadas usan lo que se elimina, así que también se eliminan:',
    deleteSchedulesUnchecked:
      'No se pudo comprobar qué tareas programadas lo usan.',
    schedulesNotDeleted:
      'Algunas tareas programadas no se pudieron eliminar, así que se conservó lo que usan',
    connectionLoadFailed: 'No se pudo cargar la configuración de conexión.',
    noWorkflowSubscriptions:
      'Este canal no tiene suscripciones a flujos de trabajo.',
    createWorkflow: 'Nuevo flujo de trabajo',
    guide: {
      title: 'Configurar empleados digitales',
      description:
        'Cree empleados digitales, deles una identidad, un modelo, conocimiento y herramientas, y elija quién puede usarlos.',
    },
  },
  models: {
    deleteProvider: 'Eliminar proveedor',
  },
  alerts: {
    windowMinutes: '{{rule}}: ventana de tiempo (minutos)',
    failureThreshold: '{{rule}}: número de fallos',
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
