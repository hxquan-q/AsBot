// AsBot copy overlay, applied by src/i18n/index.ts on top of the upstream
// catalogs, which stay untouched. Every key whose text mentions LangBot in
// any language belongs to exactly one list below; tests/unit/brand-locales
// fails when an upstream merge brings an unclassified one.
import { NAME } from './name';

/** Product copy: "LangBot" names this product and becomes the product name. */
export const PRODUCT_KEYS = [
  'agents.apiToolsCatalogUnavailable',
  'agents.langbotBuiltIn',
  'assistant.workflow.operations',
  'bots.communityMaintainedHint',
  'bots.connectionPersistentDescription',
  'bots.connectionWebhookDescription',
  'bots.description',
  'bots.dryRunSampleDescription',
  'bots.pluginHooks.commands.systemHint',
  'bots.routingLayers.rulesDescription',
  'bots.systemCommands.description',
  'common.apiKeyHint',
  'common.cliCreatedKeyHint',
  'common.cliTitle',
  'common.loginLoadErrorDesc',
  'common.mcpHint',
  'common.webhookHint',
  'guidedTour.bot.adapter.description',
  'guidedTour.runner.events.description',
  'market.filterByComponentHint',
  'monitoring.execution.webhook.redactionHint',
  'pluginPermissions.capability.langbot_info.description',
  'pluginPermissions.capability.langbot_info.label',
  'plugins.description',
  'register.description',
  'register.title',
  'schedules.catchUpHint',
  'schedules.reasons.host_lease_expired',
  'schedules.reasons.host_shutdown',
  'schedules.reasons.misfire_grace_exceeded',
  'sidebarGuide.steps.add-extension.description',
  'sidebarGuide.steps.api-integration.description',
  'sidebarGuide.steps.bots.description',
  'sidebarGuide.steps.models.description',
  'storageAnalysis.processNames.langbot',
  'storageAnalysis.sourceLabels.local_process',
  'workflows.ask.note',
  'workflows.delay.hint',
  'workflows.platform.providedByLangBot',
  'workflows.steps.operation',
  'workspace.selectDescription',
  'workspaceOperations.scopeHint',
  'wxoaMenu.deleteConfirm.description',
  'wxoaMenu.description',
  'wxoaMenu.fields.aiTextHint',
  'wxoaMenu.importConfirm.description',
  'wxoaMenu.toasts.imported',
  'wxoaMenu.toasts.savedNotSynced',
  'wxoaMenu.toasts.syncFailed',
  'wxoaMenu.wechatErrors.ipWhitelist',
];

/**
 * Copy of the upstream Space, Cloud and marketplace services. Their entries
 * are hidden while `space.enabled` is off, so the text is left as is.
 */
export const HIDDEN_WITH_SPACE_KEYS = [
  'account.bindSpace',
  'account.bindSpaceConfirmDescription',
  'account.bindSpaceFailed',
  'account.bindSpaceSuccess',
  'account.bindSpaceWarning',
  'account.spaceBoundDescription',
  'account.spaceEmailMismatch',
  'account.spaceStatus',
  'account.space_account_binding_required',
  'account.space_account_binding_requiredTitle',
  'account.space_account_not_registered',
  'account.space_dedicated_member_required',
  'account.typeSpace',
  'alerts.channel.autoDescription',
  'alerts.channel.autoDescriptionCloud',
  'alerts.channel.cloud',
  'alerts.channel.space',
  'alerts.channel.spaceMissing',
  'alerts.cta.pointPrivate',
  'alerts.cta.title',
  'alerts.spaceRecipientsHint',
  'alerts.via.space',
  'assistant.loginAccount',
  'assistantRecords.cloudUse',
  'bots.webhookSaasHint',
  'bots.webhookSaasLink',
  'cloudPlans.handoff',
  'cloud_banner.dedicated_link',
  'cloud_banner.message',
  'common.cliDownload',
  'common.loginWithSpace',
  'common.spaceAccountCannotChangePassword',
  'common.spaceLoginFailed',
  'common.spaceLoginProcessing',
  'common.spaceLoginSuccessDescription',
  'common.spaceLoginTitle',
  'githubStarPrompt.description',
  'githubStarPrompt.title',
  'models.langbotModels',
  'models.langbotModelsDescription',
  'models.loginToUseModels',
  'models.loginWithSpace',
  'models.ownerMustBindSpace',
  'models.spaceDisabledForLocalAccount',
  'models.spaceProviderDescription',
  'models.spaceTrialTooltip',
  'models.usesOwnerSpaceBilling',
  'plugins.spaceUpload.banners.authorMismatch.guide',
  'plugins.spaceUpload.banners.bindButton',
  'plugins.spaceUpload.banners.notConnected.description',
  'plugins.spaceUpload.banners.notConnected.guide',
  'plugins.spaceUpload.banners.notConnected.title',
  'plugins.spaceUpload.banners.readyToUpload.description',
  'plugins.spaceUpload.banners.sessionExpired.title',
  'plugins.spaceUpload.bindSpaceButton',
  'plugins.spaceUpload.errors.notConnected',
  'plugins.spaceUpload.errors.sessionExpired',
  'plugins.spaceUpload.prerequisitesDescription',
  'plugins.spaceUpload.req1Desc',
  'plugins.spaceUpload.req1Title',
  'plugins.spaceUpload.req2Desc',
  'plugins.spaceUpload.req2NoCreator',
  'plugins.spaceUpload.req2WaitSpace',
  'plugins.spaceUpload.reviewAccountConnected',
  'plugins.spaceUpload.reviewTargetMarketValue',
  'plugins.spaceUpload.spaceNotConnected',
  'plugins.spaceUpload.uploadSuccessDesc',
  'plugins.spaceUpload.uploadingDesc',
  'promptLibrary.description',
  'promptLibrary.favoritesNeedAccount',
  'register.initWithSpace',
  'register.spaceInfoTip2',
  'spaceShare.bindAccount',
  'spaceShare.finding.langbot_key',
  'spaceShare.mcpTitle',
  'spaceShare.needAccount',
  'spaceShare.needAccountTitle',
  'spaceShare.needCreator',
  'spaceShare.promptTitle',
  'spaceShare.reviewNotice',
  'spaceShare.skillTitle',
  'spaceShare.submittedAgentReview',
  'spaceShare.viewProgress',
  'spaceShare.workflowDescription',
  'usePrompt.fromSpace',
  'usePrompt.invalidLinkHint',
  'workflows.market.hint',
  'workflows.market.openInSpace',
  'workspace.cloudManagedDescription',
  'workspace.dedicatedSpaceMembersHint',
  'workspace.manageOnSpace',
];

/** Values that are upstream web addresses; emptied so no link renders. */
export const URL_KEYS = [
  'bots.pluginHooks.devDocsUrl',
  'bots.pluginSubscriptions.docsUrl',
  'common.dataCollectionPolicyUrl',
];

type Rewrites = Record<string, Record<string, string>>;

/**
 * Rewritten per language: compatibility text says "platform version" (the
 * version number stays upstream's), and no text points to upstream accounts
 * or docs.
 */
export const REWRITTEN: Rewrites = {
  'pluginCompat.declared': {
    'en-US': 'Supports platform {{range}}',
    'zh-Hans': '声明兼容平台版本 {{range}}',
    'zh-Hant': '宣告相容平台版本 {{range}}',
    'ja-JP': '対応プラットフォーム {{range}}',
    'es-ES': 'Compatible con la plataforma {{range}}',
    'ru-RU': 'Поддерживает платформу {{range}}',
    'th-TH': 'รองรับแพลตฟอร์ม {{range}}',
    'vi-VN': 'Hỗ trợ nền tảng {{range}}',
  },
  'pluginCompat.incompatibleBody': {
    'en-US':
      'The plugin declares platform version {{range}}; you are running {{current}}. It may not work correctly.',
    'zh-Hans':
      '插件声明支持平台版本 {{range}}，当前版本为 {{current}}。安装后可能无法正常运行。',
    'zh-Hant':
      '插件宣告支援平台版本 {{range}}，目前版本為 {{current}}。安裝後可能無法正常執行。',
    'ja-JP':
      'プラグインの対応プラットフォームバージョンは {{range}} で、現在のバージョンは {{current}} です。正常に動作しない可能性があります。',
    'es-ES':
      'El plugin declara la versión de plataforma {{range}}; usas {{current}}. Puede que no funcione correctamente.',
    'ru-RU':
      'Плагин заявляет версию платформы {{range}}, у вас {{current}}. Он может работать некорректно.',
    'th-TH':
      'ปลั๊กอินระบุว่ารองรับแพลตฟอร์มเวอร์ชัน {{range}} แต่คุณใช้ {{current}} อาจทำงานไม่ถูกต้อง',
    'vi-VN':
      'Plugin khai báo phiên bản nền tảng {{range}}; bạn đang dùng {{current}}. Plugin có thể hoạt động không đúng.',
  },
  'pluginCompat.incompatibleTitle': {
    'en-US': 'This plugin does not support your platform version',
    'zh-Hans': '该插件声明不兼容当前平台版本',
    'zh-Hant': '此插件宣告不相容目前的平台版本',
    'ja-JP':
      'このプラグインは現在のプラットフォームバージョンに対応していません',
    'es-ES': 'Este plugin no es compatible con tu versión de la plataforma',
    'ru-RU': 'Плагин не поддерживает вашу версию платформы',
    'th-TH': 'ปลั๊กอินนี้ไม่รองรับแพลตฟอร์มเวอร์ชันปัจจุบัน',
    'vi-VN': 'Plugin này không hỗ trợ phiên bản nền tảng của bạn',
  },
  'pluginCompat.installedIncompatibleBody': {
    'en-US':
      'The plugin declares platform version {{range}}; you are running {{current}}. It keeps running with its current settings. If it misbehaves, update the plugin or change your platform version.',
    'zh-Hans':
      '插件声明支持平台版本 {{range}}，当前版本为 {{current}}。插件仍会按原设置运行，如遇异常请更新插件或调整平台版本。',
    'zh-Hant':
      '插件宣告支援平台版本 {{range}}，目前版本為 {{current}}。插件仍會依原設定執行，如遇異常請更新插件或調整平台版本。',
    'ja-JP':
      'プラグインの対応プラットフォームバージョンは {{range}} で、現在のバージョンは {{current}} です。現在の設定のまま動作します。問題がある場合はプラグインを更新するかプラットフォームのバージョンを変更してください。',
    'es-ES':
      'El plugin declara la versión de plataforma {{range}}; usas {{current}}. Sigue funcionando con su configuración actual. Si falla, actualiza el plugin o cambia la versión de la plataforma.',
    'ru-RU':
      'Плагин заявляет версию платформы {{range}}, у вас {{current}}. Он продолжает работать с текущими настройками. При сбоях обновите плагин или смените версию платформы.',
    'th-TH':
      'ปลั๊กอินระบุว่ารองรับแพลตฟอร์มเวอร์ชัน {{range}} แต่คุณใช้ {{current}} ปลั๊กอินยังทำงานตามการตั้งค่าเดิม หากพบปัญหาให้อัปเดตปลั๊กอินหรือเปลี่ยนเวอร์ชันแพลตฟอร์ม',
    'vi-VN':
      'Plugin khai báo phiên bản nền tảng {{range}}; bạn đang dùng {{current}}. Plugin vẫn chạy với cấu hình hiện tại. Nếu gặp lỗi, hãy cập nhật plugin hoặc đổi phiên bản nền tảng.',
  },
  'pluginCompat.installedInvalidBody': {
    'en-US':
      "The plugin's platform version range is malformed; you are running {{current}}. It keeps running with its current settings.",
    'zh-Hans':
      '插件的平台版本范围格式不正确，当前版本为 {{current}}。插件仍会按原设置运行。',
    'zh-Hant':
      '插件的平台版本範圍格式不正確，目前版本為 {{current}}。插件仍會依原設定執行。',
    'ja-JP':
      'プラットフォームバージョン範囲の形式が正しくありません（現在のバージョン {{current}}）。現在の設定のまま動作します。',
    'es-ES':
      'El rango de versiones de plataforma del plugin no es válido; usas {{current}}. Sigue funcionando con su configuración actual.',
    'ru-RU':
      'Диапазон версий платформы в плагине задан неверно, у вас {{current}}. Он продолжает работать с текущими настройками.',
    'th-TH':
      'รูปแบบช่วงเวอร์ชันแพลตฟอร์มของปลั๊กอินไม่ถูกต้อง (คุณใช้ {{current}}) ปลั๊กอินยังทำงานตามการตั้งค่าเดิม',
    'vi-VN':
      'Phạm vi phiên bản nền tảng của plugin bị sai định dạng; bạn đang dùng {{current}}. Plugin vẫn chạy với cấu hình hiện tại.',
  },
  'pluginCompat.invalidBody': {
    'en-US':
      "The plugin's platform version range is malformed, so compatibility with {{current}} cannot be determined. It may not work correctly.",
    'zh-Hans':
      '插件的平台版本范围格式不正确，无法判断是否兼容当前版本 {{current}}。安装后可能无法正常运行。',
    'zh-Hant':
      '插件的平台版本範圍格式不正確，無法判斷是否相容目前版本 {{current}}。安裝後可能無法正常執行。',
    'ja-JP':
      'プラットフォームバージョン範囲の形式が正しくないため、現在のバージョン {{current}} との互換性を判断できません。正常に動作しない可能性があります。',
    'es-ES':
      'El rango de versiones de plataforma del plugin no es válido, así que no se puede determinar la compatibilidad con {{current}}. Puede que no funcione correctamente.',
    'ru-RU':
      'Диапазон версий платформы в плагине задан неверно, поэтому совместимость с {{current}} определить нельзя. Он может работать некорректно.',
    'th-TH':
      'รูปแบบช่วงเวอร์ชันแพลตฟอร์มของปลั๊กอินไม่ถูกต้อง จึงไม่สามารถตรวจสอบความเข้ากันได้กับ {{current}} อาจทำงานไม่ถูกต้อง',
    'vi-VN':
      'Phạm vi phiên bản nền tảng của plugin bị sai định dạng nên không thể xác định tương thích với {{current}}. Plugin có thể hoạt động không đúng.',
  },
  'pluginCompat.noCompatibleVersion': {
    'en-US':
      'No version of this plugin supports your platform version ({{current}}), so it cannot be installed yet.',
    'zh-Hans':
      '该插件没有兼容当前平台版本（{{current}}）的版本，暂时无法安装。',
    'zh-Hant':
      '此插件沒有相容目前平台版本（{{current}}）的版本，暫時無法安裝。',
    'ja-JP':
      '現在のプラットフォームバージョン（{{current}}）に対応するバージョンがないため、インストールできません。',
    'es-ES':
      'Ninguna versión de este plugin es compatible con tu versión de la plataforma ({{current}}), por lo que aún no se puede instalar.',
    'ru-RU':
      'Ни одна версия плагина не поддерживает вашу версию платформы ({{current}}), поэтому установить его пока нельзя.',
    'th-TH':
      'ไม่มีเวอร์ชันใดของปลั๊กอินนี้ที่รองรับแพลตฟอร์มเวอร์ชันของคุณ ({{current}}) จึงยังติดตั้งไม่ได้',
    'vi-VN':
      'Không có phiên bản nào của plugin này hỗ trợ phiên bản nền tảng của bạn ({{current}}), nên chưa thể cài đặt.',
  },
  'pluginCompat.switchedVersion': {
    'en-US':
      'Version {{requested}} from the link does not support your platform version. Installing compatible version {{version}} instead.',
    'zh-Hans':
      '链接中的版本 {{requested}} 不兼容当前平台版本，已为你选择兼容版本 {{version}}。',
    'zh-Hant':
      '連結中的版本 {{requested}} 不相容目前的平台版本，已為你選擇相容版本 {{version}}。',
    'ja-JP':
      'リンクのバージョン {{requested}} は現在のプラットフォームバージョンに対応していないため、対応バージョン {{version}} を選択しました。',
    'es-ES':
      'La versión {{requested}} del enlace no es compatible con tu versión de la plataforma. Se instalará la versión compatible {{version}}.',
    'ru-RU':
      'Версия {{requested}} из ссылки не поддерживает вашу версию платформы. Будет установлена совместимая версия {{version}}.',
    'th-TH':
      'เวอร์ชัน {{requested}} จากลิงก์ไม่รองรับแพลตฟอร์มเวอร์ชันของคุณ ระบบจะติดตั้งเวอร์ชันที่รองรับ {{version}} แทน',
    'vi-VN':
      'Phiên bản {{requested}} trong liên kết không hỗ trợ phiên bản nền tảng của bạn. Sẽ cài phiên bản tương thích {{version}}.',
  },
  'assistant.setupRequired': {
    'en-US': 'Configure a model to start using the workspace assistant.',
    'zh-Hans': '配置模型后即可开始使用工作区助手。',
    'zh-Hant': '設定模型後即可開始使用工作區助手。',
    'ja-JP': 'モデルを設定すると、ワークスペースアシスタントを利用できます。',
    'es-ES':
      'Configura un modelo para empezar a usar el asistente del espacio de trabajo.',
    'ru-RU':
      'Настройте модель, чтобы начать пользоваться помощником рабочего пространства.',
    'th-TH': 'ตั้งค่าโมเดลเพื่อเริ่มใช้ผู้ช่วยพื้นที่ทำงาน',
    'vi-VN': 'Cấu hình mô hình để bắt đầu sử dụng trợ lý không gian làm việc.',
  },
  'pipelineMigration.notices.customRunner': {
    'en-US':
      'Legacy custom runners must be rewritten as plugin runners before they can be bound.',
    'zh-Hans': '旧版自定义 Runner 需要改写为插件 Runner 后再绑定。',
    'zh-Hant': '舊版自訂 Runner 需要改寫為外掛 Runner 後再綁定。',
    'ja-JP':
      '旧形式のカスタム Runner は、プラグイン Runner として書き直してからバインドしてください。',
    'es-ES':
      'Los runners personalizados antiguos deben reescribirse como runners de plugin antes de vincularlos.',
    'ru-RU':
      'Устаревшие пользовательские runner нужно переписать как runner-плагины перед привязкой.',
    'th-TH':
      'Runner แบบกำหนดเองรุ่นเก่าต้องเขียนใหม่เป็น Runner แบบปลั๊กอินก่อนจึงจะผูกได้',
    'vi-VN':
      'Runner tùy chỉnh kiểu cũ cần được viết lại thành runner dạng plugin trước khi liên kết.',
  },
  'wizard.botConfig.messageReceivedLocalAccountWarning': {
    'en-US':
      'The bot-side connection is configured correctly and received an IM message. No model is set up yet, so replies may fail; continue to the next step to add your own model.',
    'zh-Hans':
      '机器人侧已配置正常并成功收到 IM 消息。当前还没有配置模型，回复可能报错；可以进入下一步添加自己的模型。',
    'zh-Hant':
      '機器人側已配置正常並成功收到 IM 訊息。目前還沒有設定模型，回覆可能報錯；可以進入下一步新增自己的模型。',
    'ja-JP':
      'ボット側の接続設定は正常で、IM メッセージを受信できています。まだモデルが設定されていないため応答が失敗する場合がありますが、次のステップで独自のモデルを追加できます。',
    'es-ES':
      'La conexión del Bot está configurada correctamente y recibió un mensaje. Aún no hay un modelo configurado, así que las respuestas pueden fallar; continúa al siguiente paso para añadir tu propio modelo.',
    'ru-RU':
      'Подключение бота настроено правильно, и сообщение получено. Модель ещё не настроена, поэтому ответы могут завершаться ошибкой; перейдите к следующему шагу, чтобы добавить собственную модель.',
    'th-TH':
      'การเชื่อมต่อฝั่ง Bot ได้รับการกำหนดค่าอย่างถูกต้องและได้รับข้อความแล้ว ยังไม่ได้ตั้งค่าโมเดล การตอบกลับอาจล้มเหลว โปรดไปยังขั้นตอนถัดไปเพื่อเพิ่มโมเดลของคุณเอง',
    'vi-VN':
      'Kết nối phía Bot đã được cấu hình đúng và đã nhận được tin nhắn. Chưa cấu hình mô hình nên phản hồi có thể thất bại; hãy tiếp tục sang bước tiếp theo để thêm mô hình của riêng bạn.',
  },
};

type Catalog = { [key: string]: unknown };

function update(
  catalog: Catalog,
  path: string,
  change: (value: string) => string,
): Catalog {
  const [head, ...rest] = path.split('.');
  const value = catalog[head];
  if (rest.length === 0) {
    return typeof value === 'string'
      ? { ...catalog, [head]: change(value) }
      : catalog;
  }
  if (!value || typeof value !== 'object') return catalog;
  return {
    ...catalog,
    [head]: update(value as Catalog, rest.join('.'), change),
  };
}

/** Apply the overlay to one language's catalog without mutating it. */
export function applyBrandCopy(language: string, catalog: Catalog): Catalog {
  let result = catalog;
  for (const key of PRODUCT_KEYS)
    result = update(result, key, (text) => text.replaceAll('LangBot', NAME));
  for (const [key, texts] of Object.entries(REWRITTEN)) {
    const text = texts[language];
    if (text !== undefined) result = update(result, key, () => text);
  }
  for (const key of URL_KEYS) result = update(result, key, () => '');
  return result;
}
