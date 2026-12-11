// AsBot-only strings, mounted as the `asbot` namespace of each locale.
export default {
  bundledPlugins: {
    title: 'Plugin tích hợp sẵn',
    description:
      'Plugin chính thức đi kèm nền tảng, cài đặt không cần kết nối internet.',
    loadFailed: 'Không tải được plugin tích hợp sẵn.',
    empty: 'Không có plugin tích hợp sẵn nào.',
    installed: 'Đã cài đặt',
    install: 'Cài đặt',
    update: 'Cập nhật lên v{{version}}',
    installedVersion: 'Đã cài v{{version}}',
  },
  digitalEmployees: {
    workflowSubscriptionsCount: 'Số đăng ký: {{count}}',
    searchEmployees: 'Tìm theo tên nhân viên, mô tả hoặc tên kênh',
    title: 'Nhân viên số',
    description:
      'Mỗi nhân viên số có danh tính, mô hình, tri thức và công cụ riêng. Nhân viên của bạn dùng nó trong hệ thống nghiệp vụ và trên bàn làm việc.',
    create: 'Tạo nhân viên số',
    uncategorized: 'Chưa phân loại',
    enabled: 'Đang bật',
    disabled: 'Đang tắt',
    accessAll: 'Tất cả nhân viên',
    accessByRole: 'Theo vai trò',
    accessRoles: 'Vai trò: {{roles}}',
    accessNoRole: 'Chưa cấp cho vai trò nào',
    nameSeparator: ', ',
    quotedName: '"{{name}}"',
    sharedWithEmployees: 'Dùng chung cài đặt với nhân viên số khác: {{count}}',
    more: 'Thao tác khác',
    copy: 'Nhân bản',
    saveToOpen: 'Lưu các thay đổi để mở {{name}}.',
    keepEditing: 'Tiếp tục chỉnh sửa',
    saveAndContinue: 'Lưu và tiếp tục',
    discardAndReturn: 'Bỏ thay đổi và quay lại',
    discardBotEdits: 'Bỏ các thay đổi chưa lưu?',
    eligibility: 'Quyền sử dụng',
    noAccess: 'Không có quyền',
    openBot: 'Kênh và định tuyến',
    openProcessor: 'Cài đặt bộ xử lý',
    copied: 'Đã nhân bản nhân viên số',
    copyFailed: 'Không thể nhân bản nhân viên số',
    copyName: '{{name}} (bản sao)',
    deleteTitle: 'Xóa "{{name}}"?',
    deleteDescription:
      'Sau khi xóa, nhân viên không thể dùng nó nữa. Không thể hoàn tác.',
    deleteKeepsShared: 'Cài đặt được giữ lại vì {{names}} vẫn đang dùng.',
    deleteKeepsChat:
      'Chat mà nó dùng được giữ lại. Nếu không cần nữa, hãy xóa trên trang bộ xử lý trong Cấu hình nâng cao.',
    deleteProcessor: 'Xóa luôn cài đặt riêng của nó',
    deleteProcessorHint:
      'Bộ xử lý lưu danh tính, mô hình và công cụ. Không bot nào khác dùng nó.',
    deletedKeptProcessor:
      'Đã xóa nhân viên số, nhưng không thể xóa cài đặt riêng của nó.',
    createDescription:
      'Trước hết hãy đặt nó là ai. Tri thức, công cụ và quyền dùng có thể thêm sau trên trang của nó.',
    name: 'Tên',
    namePlaceholder: 'Ví dụ: Trợ lý bảo trì thiết bị',
    nameRequired: 'Hãy nhập tên.',
    oneLine: 'Mô tả một dòng',
    oneLinePlaceholder:
      'Ví dụ: Trả lời câu hỏi về sự cố thiết bị và hồ sơ sửa chữa',
    identity: 'Danh tính',
    identityHint:
      'Trở thành prompt hệ thống: cho mô hình biết nó là ai để tự giới thiệu bằng tên này.',
    resetIdentity: 'Dùng mẫu',
    identityTemplate:
      'Bạn là "{{name}}", một nhân viên số của công ty này. Hãy trả lời đồng nghiệp ngắn gọn và chuyên nghiệp. Khi không chắc chắn, hãy nói rõ thay vì bịa dữ liệu. Khi giới thiệu bản thân, chỉ nói bạn là {{name}}; không nhắc đến mô hình nền tảng hay nhà cung cấp của nó.',
    identityNamePlaceholder: 'nhân viên số này',
    connection: 'Kết nối hệ thống nghiệp vụ',
    connectionInherited:
      'Dùng cài đặt token của "{{name}}": khóa công khai, bên phát hành, đối tượng và trường người dùng.',
    connectionNew: 'Nhập cách hệ thống nghiệp vụ ký token cho người dùng.',
    editConnection: 'Sửa',
    keyRequired: 'Hãy nhập khóa công khai của token.',
    created: 'Đã tạo nhân viên số',
    createFailed: 'Không thể tạo nhân viên số',
    createSubmit: 'Tạo',
    noRunner:
      'Không có runner khả dụng. Hãy cài đặt hoặc bật một runner trước.',
    saved: 'Đã lưu',
    saveFailed: 'Không thể lưu',
    unsaved: 'Có thay đổi chưa lưu',
    tabOrchestration: 'Thiết kế',
    tabAccess: 'Quyền dùng',
    tabRuns: 'Lần chạy',
    tabSessions: 'Phiên',
    persona: 'Tính cách và logic trả lời',
    insertIdentity: 'Chèn mẫu danh tính',
    tools: 'Công cụ',
    toolsInAdvanced: 'Cấu hình phần mở rộng và công cụ',
    manageTools: 'Quản lý công cụ',
    workbench: 'Hiển thị',
    starterCount: 'Gợi ý mở đầu: {{count}}',
    limits: 'Giới hạn sử dụng',
    monthlyTokens: '{{tokens}} token mỗi nhân viên mỗi tháng',
    noLimit: 'Không giới hạn',
    moreSettings:
      'Quản lý ngữ cảnh, môi trường chạy và sandbox trong cài đặt bộ xử lý.',
    preview: 'Xem trước và gỡ lỗi',
    previewHint: 'Gửi một tin nhắn để xem nó trả lời thế nào.',
    previewUnavailable: 'Hãy thiết lập trước để xem trước.',
    previewNoPermission: 'Bạn không có quyền chạy xem trước.',
    sharedBanner:
      'Cài đặt này cũng được dùng bởi {{names}}. Thay đổi ở đây sẽ ảnh hưởng đến tất cả.',
    makeDedicated: 'Tạo bản sao riêng',
    madeDedicated: 'Nhân viên số này đã có cài đặt riêng',
    makeDedicatedFailed: 'Không thể sao chép cài đặt',
    saveFirst: 'Hãy lưu thay đổi trước',
    savedNotApplied: 'Đã lưu tuyến, nhưng bot không áp dụng được cài đặt mới.',
    rollbackFailed:
      'Không xóa được bộ xử lý vừa tạo. Hãy tự xóa trên trang bộ xử lý trong Cấu hình nâng cao.',
    unsupportedProcessor: 'Chỉ có thể sao chép Agent hoặc Chat.',
    notRouted:
      'Không có tuyến tin nhắn nào có thể chuyển đến nó. Hãy sửa tuyến của bot trong Cấu hình nâng cao.',
    otherTargetBanner:
      'Tin nhắn của nhân viên số này do quy trình hoặc bộ xử lý plugin xử lý; loại này được quản lý trong Cấu hình nâng cao.',
    needsManage: 'Cần quyền quản lý để xem mục này.',
    chatBanner:
      'Nhân viên số này dùng một Chat (loại bộ xử lý trước đây). Tiện ích mở rộng và công cụ được quản lý trên trang bộ xử lý.',
    legacyChatBanner:
      'Nhân viên số này dùng một Chat có định dạng cấu hình cũ. Hãy chuyển đổi trên trang bộ xử lý trước khi sửa ở đây.',
    noProcessorBanner:
      'Tin nhắn gửi đến nhân viên số này chưa được chuyển cho Agent hay Chat nào.',
    missingProcessorBanner:
      'Bộ xử lý mà nhân viên số này từng dùng không còn tồn tại.',
    createDedicated: 'Tạo cài đặt riêng',
    createdDedicated: 'Đã tạo cài đặt',
    runnerUnavailable:
      'Runner của bộ xử lý không khả dụng. Hãy mở bộ xử lý để chọn runner khác.',
    noProcessorRuns: 'Chưa có bộ xử lý nên chưa có lần chạy nào.',
    accessTitle: 'Ai được dùng',
    accessDescription:
      'Nhân viên được đăng ký lần đầu tiên họ mở bất kỳ nhân viên số nào từ hệ thống nghiệp vụ. Thay đổi ở đây có hiệu lực ngay.',
    accessAllHint: 'Mọi nhân viên đăng nhập qua hệ thống nghiệp vụ.',
    accessByRoleHint: 'Chỉ nhân viên có vai trò được chọn bên dưới.',
    grantingRoles: 'Vai trò được cấp',
    grantingRolesHint:
      'Thay đổi có hiệu lực ngay. Vai trò và thành viên được quản lý trên trang Nhân viên.',
    rolesNoPermission: 'Bạn không có quyền quản lý vai trò nhân viên.',
    rolesChanged:
      'Vai trò đã thay đổi. Hãy kiểm tra danh sách mới trước khi thay đổi quyền truy cập.',
    rolesLoadFailed: 'Không thể tải vai trò.',
    noRoles: 'Chưa có vai trò. Hãy tạo trong Vai trò và quyền.',
    roleGranted: '"{{role}}" giờ có thể dùng nó',
    roleRevoked: '"{{role}}" không còn dùng được nó',
    roleUpdateFailed: 'Không thể cập nhật vai trò',
    employeesTitle: 'Nhân viên đã đăng ký',
    employeesHint:
      'Cột Quyền sử dụng cho biết ai có thể dùng nhân viên số này và quyền được cấp theo cách nào.',
    employeesEmpty:
      'Chưa có nhân viên. Nhân viên sẽ xuất hiện ở đây sau lần đầu mở nhân viên số từ hệ thống nghiệp vụ.',
    connectionTitle: 'Địa chỉ trò chuyện và token',
    connectionHint:
      'Cách hệ thống nghiệp vụ truy cập nhân viên số này và xác nhận người dùng. Được lưu cùng trang.',
    routesTitle: 'Định tuyến sự kiện',
    routesHint: 'Đặt đích xử lý sự kiện của kênh này.',
    editRoutes: 'Sửa định tuyến',
    viewRoutes: 'Xem định tuyến',
    noRoutes: 'Không có định tuyến.',
    routePrivate: 'Trò chuyện riêng',
    routeGroup: 'Trò chuyện nhóm',
    routeMentioned: 'Khi được nhắc đến',
    routeDiscard: 'Bỏ qua',
    routeOff: 'Đang tắt',
    loadFailed: 'Không tải được nhân viên số.',
    loadingChannelOptions: 'Đang tải các tùy chọn cấu hình kênh…',
    channelOptionsFailed: 'Không thể tải các tùy chọn cấu hình kênh',
    channelFieldsUnchecked: 'Chưa kiểm tra các trường bắt buộc.',
    tabChannels: 'Kênh',
    tabTriggers: 'Kích hoạt',
    tabConnection: 'Kết nối bàn làm việc',
    sharedShort: 'Dùng chung thiết lập',
    channelCount: 'Kênh khác: {{count}}',
    triggerCountsLoading: 'Đang đếm các trình kích hoạt đang bật…',
    triggerCountsFailed:
      'Không thể đếm trình kích hoạt đang bật vì chưa tải được tác vụ theo lịch.',
    activeTriggers: 'Kích hoạt đang bật: {{count}}',
    personaHint:
      'Nó là ai và trả lời thế nào. Cách xử lý sự kiện từ các kích hoạt cũng ghi ở đây.',
    toolsAndWorkbench: 'Công cụ và bàn làm việc',
    channelsAccessNotice:
      'Quyền dùng (ai được dùng) chỉ áp dụng cho bàn làm việc của hệ thống nghiệp vụ. Ở các kênh khác, nó trả lời thành viên trong các cuộc trò chuyện của nền tảng đó.',
    channelsTitle: 'Kênh',
    channelsHint:
      'Nơi nhân viên dùng nó. Mọi kênh dùng chung danh tính, mô hình, kiến thức và công cụ.',
    attachBot: 'Kết nối kênh hiện có',
    addChannel: 'Thêm kênh',
    workbenchChannel: 'Bàn làm việc của hệ thống nghiệp vụ',
    channelSettings: 'Cài đặt',
    enableChannel: 'Bật {{name}}',
    channelMore: 'Thao tác khác cho {{name}}',
    detachChannel: 'Gỡ',
    deleteChannel: 'Xóa kênh',
    channelsNeedProcessor:
      'Hãy tạo thiết lập riêng trước; kênh và kích hoạt đều dẫn tới đó.',
    noChannels:
      'Chưa có kênh khác. Thêm kênh để dùng nó trên WeCom, Feishu, DingTalk, Telegram và các nền tảng khác.',
    detachTitle: 'Gỡ "{{name}}" khỏi nhân viên số này?',
    detachDescription:
      'Chỉ gỡ các tuyến dẫn tới nhân viên số này. Bot và các tuyến khác vẫn giữ nguyên.',
    deleteChannelTitle: 'Xóa kênh "{{name}}"?',
    deleteChannelDescription:
      'Bot sẽ bị xóa và nền tảng này không thể dùng nhân viên số nữa. Không thể hoàn tác.',
    defaultChannel: 'Mặc định',
    channelMissingFields: 'Các trường cần điền: {{fields}}',
    fieldSeparator: ', ',
    editEventTrigger: 'Sửa trình kích hoạt: {{name}}',
    channelUnfinished: 'Chưa thiết lập xong',
    channelDefaultName: '{{employee}} · {{platform}}',
    addChannelProgress: 'Bước {{step}}/3: {{title}}',
    addChannelStep1: 'Chọn nền tảng',
    addChannelStep2: 'Tên và thông tin xác thực',
    addChannelStep3: 'Hoàn tất thiết lập',
    channelName: 'Tên kênh',
    addChannelCreatesDisabled:
      'Bot được tạo ở trạng thái tắt. Tin nhắn riêng và tin nhắn nhóm nhắc tới nó sẽ chuyển cho nhân viên số này. Bạn bật nó ở bước tiếp theo.',
    addChannelFailed: 'Không thêm được kênh',
    addChannelFinishHint:
      'Đã tạo bot. Hoàn tất thiết lập trên nền tảng theo thông tin bên dưới rồi bật nó.',
    channelSettingsIncomplete:
      'Vẫn còn thiết lập bắt buộc để trống. Hãy điền bên dưới, hoặc sau này trong Cài đặt của kênh.',
    channelEnabled: 'Đã bật kênh',
    channelSetupLoadFailed: 'Đã tạo kênh nhưng không thể tải thông tin kết nối',
    previousStep: 'Quay lại',
    createChannel: 'Tạo (đang tắt)',
    enableLater: 'Bật sau',
    enableChannelNow: 'Bật',
    attachBotDescription:
      'Tin nhắn của nó sẽ chuyển cho nhân viên số này. Tuyến của các sự kiện khác giữ nguyên.',
    attachSelectionDescription:
      'Tin nhắn từ {{channel}} sẽ được chuyển tới {{employee}}. Các tuyến sự kiện khác được giữ nguyên.',
    channelPreviewChanged:
      'Thông tin kênh đã thay đổi. Hãy kiểm tra đích đến mới trước khi xác nhận.',
    channelNoLongerAvailable:
      'Kênh này không còn trong danh sách có thể kết nối.',
    searchExistingChannels: 'Tìm theo tên kênh hoặc nền tảng',
    noBotsToAttach: 'Không có bot nào khác để dùng. Hãy thêm kênh.',
    attachSubmit: 'Dùng bot này',
    channelAttached: 'Đã thêm kênh',
    deleteChannels: 'Xóa cả các kênh ({{count}})',
    deleteChannelsHint:
      'Bot của các kênh sẽ bị xóa. Nếu không chọn, chúng vẫn giữ và tiếp tục trả lời bằng thiết lập này.',
    deleteKeepsUsed:
      'Thiết lập được giữ lại vì các bot khác vẫn chuyển sự kiện tới đó.',
    makeDedicatedChannels:
      'Chọn các kênh chuyển sang bản sao. Các kênh còn lại tiếp tục dùng thiết lập chung.',
    schedulesTitle: 'Tác vụ định kỳ',
    schedulesHint:
      'Các tác vụ chạy nó vào giờ định sẵn, hoặc cho nó nói trong một kênh.',
    addSchedule: 'Tạo tác vụ định kỳ',
    scheduleName: '{{name}} · tác vụ định kỳ',
    schedulesChatOnlyChannels:
      'Nó dùng Chat, chỉ trả lời trong cuộc trò chuyện, nên tác vụ sẽ nói trong một kênh của nó.',
    schedulesChatNeedsChannel:
      'Nó dùng Chat nên tác vụ chỉ có thể nói trong kênh. Hãy thêm kênh trước; bàn làm việc của hệ thống nghiệp vụ không nhận tin nhắn do bot gửi trước.',
    noSchedules: 'Chưa có tác vụ định kỳ.',
    channelDisabled: 'Kênh đã tắt',
    searchEvents: 'Tìm trình kích hoạt sự kiện',
    eventsTitle: 'Kích hoạt theo sự kiện',
    eventsHint:
      'Các sự kiện ngoài tin nhắn trên kênh, như có người vào nhóm, để nó xử lý.',
    addEventTrigger: 'Thêm kích hoạt theo sự kiện',
    eventsNeedAgent:
      'Chỉ Agent xử lý được sự kiện ngoài tin nhắn; ở đây đang dùng Chat.',
    eventsNeedChannel:
      'Hãy thêm kênh trước: bàn làm việc của hệ thống nghiệp vụ chỉ gửi tin nhắn.',
    noEventTriggers: 'Chưa có kích hoạt theo sự kiện.',
    enableTrigger: 'Bật {{name}}',
    removeTrigger: 'Xóa {{name}}',
    triggerAdded: 'Đã thêm kích hoạt theo sự kiện',
    triggerRemoved: 'Đã xóa kích hoạt theo sự kiện',
    addEventTriggerDescription: 'Chọn kênh và một sự kiện của nền tảng đó.',
    triggerChannel: 'Kênh',
    selectListenerChannel: 'Chọn kênh để xem các đăng ký',
    triggerEvent: 'Sự kiện',
    chooseEvent: 'Chọn sự kiện',
    triggerOptionsChanged:
      'Kênh hoặc sự kiện đã thay đổi. Hãy kiểm tra danh sách điều kiện kích hoạt mới nhất.',
    noEventsToAdd: 'Kênh này không có sự kiện nào khác có thể giao cho nó.',
    eventsPersonaHint:
      'Mô tả cách xử lý sự kiện này trong tính cách ở thẻ Thiết kế.',
    addEventTriggerSubmit: 'Thêm',
    sessionChannel: 'Kênh',
    attachMovesFrom:
      'Tin nhắn của nó hiện đi tới các đích sau; chúng sẽ chuyển sang đây:',
    attachTargetEmployee: 'Nhân viên số {{names}}',
    deleteKeepsSharedChannels:
      'Các kênh của nó ({{count}}) được giữ lại: với thiết lập dùng chung, chúng có thể đang trả lời cho cả các nhân viên số khác.',
    deleteKeepsBusyChannels:
      '{{names}} còn phục vụ mục đích khác (tuyến khác, plugin hoặc tác vụ định kỳ) nên được giữ lại.',
    deleteChannelBusy:
      'Kênh này còn phục vụ mục đích khác (tuyến khác, plugin hoặc tác vụ định kỳ chạy bộ xử lý khác) nên không thể xóa ở đây. Hãy gỡ nó khỏi nhân viên số này trước, hoặc xử lý trong trang bot ở phần Cấu hình nâng cao.',
    deleteSchedules:
      'Các tác vụ định kỳ này dùng những gì bị xóa nên cũng bị xóa:',
    deleteSchedulesUnchecked:
      'Không kiểm tra được những tác vụ định kỳ nào đang dùng nó.',
    schedulesNotDeleted:
      'Không xóa được một số tác vụ định kỳ, nên những gì chúng dùng được giữ lại',
    connectionLoadFailed: 'Không thể tải cài đặt kết nối.',
    noWorkflowSubscriptions: 'Kênh này chưa đăng ký quy trình nào.',
    createWorkflow: 'Tạo quy trình',
    guide: {
      title: 'Thiết lập nhân viên số',
      description:
        'Tạo nhân viên số, đặt danh tính, mô hình, tri thức và công cụ, rồi chọn ai được dùng.',
    },
  },
  models: {
    deleteProvider: 'Xóa nhà cung cấp',
  },
  alerts: {
    windowMinutes: '{{rule}}: khoảng thời gian (phút)',
    failureThreshold: '{{rule}}: số lần lỗi',
  },
  chatPreview: {
    empty: 'Gửi một tin nhắn để xem nó trả lời thế nào.',
    starters: 'Gợi ý mở đầu',
    message: 'Tin nhắn',
    placeholder: 'Nhập tin nhắn (Enter để gửi, Shift+Enter để xuống dòng)',
    send: 'Gửi',
    stop: 'Dừng',
    clear: 'Xóa cuộc trò chuyện',
    thinking: 'Đang trả lời',
  },
};
