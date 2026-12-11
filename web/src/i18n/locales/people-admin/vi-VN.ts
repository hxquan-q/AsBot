// AsBot: the Members and people and the Roles and permissions pages.
export default {
  title: 'Thành viên và nhân sự',
  description:
    'Xem nhân sự theo phòng ban, đổi phòng ban và vai trò trong trang chi tiết',
  noPermission: 'Bạn không có quyền xem thành viên và nhân sự.',
  tabs: {
    people: 'Nhân sự nghiệp vụ',
    members: 'Thành viên quản trị',
    usage: 'Mức sử dụng',
    activity: 'Lịch sử sử dụng',
  },
  departments: {
    heading: 'Phòng ban',
    all: 'Tất cả nhân sự',
    unassigned: 'Chưa có phòng ban',
    manage: 'Quản lý phòng ban',
    filterLabel: 'Lọc nhân sự theo phòng ban',
  },
  list: {
    roles: 'Vai trò',
    bots: 'Nhân viên số được cấp qua vai trò',
    open: 'Mở chi tiết của {{name}}',
  },
  person: {
    back: 'Thành viên và nhân sự',
    notFound: 'Không tìm thấy nhân sự này, có thể đã bị xóa.',
    accountActions: 'Tài khoản',
    departmentTitle: 'Phòng ban',
    departmentHint:
      'Phòng ban chỉ dùng để nhóm, lọc và thống kê. Đổi phòng ban không thay đổi vai trò hay các nhân viên số được dùng.',
    departmentSaved: 'Đã lưu phòng ban.',
    rolesTitle: 'Vai trò',
    rolesHint:
      'Chỉ vai trò quyết định nhân sự được dùng nhân viên số nào. Chọn vai trò rồi lưu; không thể cấp nhân viên số trực tiếp cho một người.',
    rolesSaved: 'Đã lưu vai trò.',
    grants: 'Cấp: {{bots}}',
    grantsNone: 'Không cấp nhân viên số nào',
    noRolesYet: 'Chưa có vai trò. Tạo vai trò trong “Vai trò và quyền”.',
    gains: 'Dùng được thêm sau khi lưu: {{bots}}',
    losses: 'Không còn được vai trò cấp sau khi lưu: {{bots}}',
    lossesHint:
      'Những nhân viên số mở cho mọi người dùng đã đăng nhập vẫn dùng được.',
    effectiveTitle: 'Quyền hiệu lực',
    effectiveHint:
      'Tính theo các vai trò đã lưu. Nhân viên số mở cho mọi người dùng đã đăng nhập thì ai cũng dùng được nên không liệt kê ở đây.',
    effectiveEmpty: 'Các vai trò đã lưu không cấp nhân viên số nào.',
    fromRoles: 'Từ: {{roles}}',
  },
  unsaved: {
    badge: 'Chưa lưu',
    title: 'Bỏ các thay đổi chưa lưu?',
    description: 'Các thay đổi chưa được lưu và sẽ mất nếu bạn rời đi.',
    discard: 'Bỏ thay đổi',
    keep: 'Tiếp tục chỉnh sửa',
  },
  members: {
    intro:
      'Thành viên quản trị đăng nhập vào trang quản trị. Mỗi người có một vai trò không gian làm việc, quyết định các thao tác quản trị được phép. Thành viên quản trị không thuộc phòng ban.',
    name: 'Thành viên',
    role: 'Vai trò không gian làm việc',
    joined: 'Ngày tham gia',
    invite: 'Mời thành viên',
    manageHint:
      'Đổi vai trò không gian làm việc của thành viên hoặc xóa thành viên trong Thành viên và nhân sự.',
    empty: 'Chưa có thành viên quản trị.',
    loadError: 'Không tải được thành viên quản trị',
    notFound: 'Không tìm thấy thành viên này, có thể đã bị gỡ.',
    roleHint:
      'Vai trò không gian làm việc quyết định thành viên này được làm gì trong trang quản trị. Không thể chuyển quyền sở hữu.',
    ownerLocked: 'Không thể đổi vai trò của chủ sở hữu.',
    noUpdatePermission: 'Bạn không có quyền đổi vai trò của thành viên.',
    removeTitle: 'Gỡ {{name}}?',
    removeDescription:
      'Sau khi gỡ, thành viên này không thể đăng nhập trang quản trị của không gian làm việc này nữa.',
    permissionsHint: 'Theo vai trò không gian làm việc đã lưu.',
    gains: 'Có thêm sau khi lưu: {{permissions}}',
    losses: 'Mất sau khi lưu: {{permissions}}',
  },
  roles: {
    title: 'Vai trò và quyền',
    description:
      'Vai trò quyết định nhân sự nghiệp vụ dùng được nhân viên số nào và thành viên quản trị được làm gì',
    noPermission: 'Bạn không có quyền xem vai trò và quyền.',
    businessTitle: 'Vai trò sử dụng nhân viên số',
    businessHint:
      'Gán cho nhân sự nghiệp vụ. Một người có thể có nhiều vai trò và dùng được mọi nhân viên số các vai trò đó cấp.',
    businessEmpty:
      'Chưa có vai trò. Tạo vai trò, chọn các nhân viên số nó cấp rồi gán cho nhân sự.',
    workspaceTitle: 'Vai trò quản trị',
    workspaceHint:
      'Năm vai trò có sẵn, mỗi thành viên quản trị một vai trò. Hệ thống định nghĩa các quyền.',
    holders: 'Số người giữ vai trò',
    grantedBots: 'Nhân viên số được cấp',
    permissionCount: '{{n}} quyền',
    notAssignable: 'Không thể gán',
    open: 'Mở vai trò {{name}}',
    back: 'Vai trò và quyền',
    notFound: 'Vai trò này không còn tồn tại.',
    permissionsTitle: 'Quyền',
    botModule: 'Sử dụng nhân viên số',
    botModuleHint:
      'Chọn các nhân viên số vai trò này cấp. Khi lưu sẽ áp dụng cho mọi người giữ vai trò.',
    botsSaved: 'Đã lưu nhân viên số được cấp.',
    affects: 'Số người giữ vai trò bị ảnh hưởng: {{n}}',
    holdersTitle: 'Thành viên đã gán',
    holdersHint:
      'Người bị gỡ vai trò này vẫn dùng được nhân viên số nếu vai trò khác của họ cũng cấp, hoặc nhân viên số đó mở cho mọi người dùng đã đăng nhập.',
    holdersEmpty: 'Chưa ai giữ vai trò này.',
    readOnly: 'Vai trò có sẵn; không thể đổi quyền.',
    workspaceHoldersHint:
      'Đổi vai trò không gian làm việc của thành viên trong trang chi tiết thành viên.',
    matrixUnavailable: 'Chi tiết quyền hiện không khả dụng.',
    granted: 'đã cấp',
    notGranted: 'chưa cấp',
  },
  module: {
    workspace: 'Không gian làm việc',
    member: 'Thành viên và nhân sự',
    resource: 'Tài nguyên',
    runtime: 'Chạy',
    provider_secret: 'Thông tin xác thực mô hình',
    api_key: 'Khóa API',
    audit: 'Kiểm tra',
    data: 'Dữ liệu',
    billing_link: 'Thanh toán',
  },
  permission: {
    workspace: {
      view: 'Xem không gian làm việc',
      update: 'Đổi cài đặt không gian làm việc',
      delete: 'Xóa không gian làm việc',
    },
    member: {
      view: 'Xem thành viên quản trị',
      invite: 'Mời thành viên, quản lý nhân sự nghiệp vụ, phòng ban và vai trò',
      update_role: 'Đổi vai trò của thành viên quản trị',
      remove: 'Gỡ thành viên quản trị',
    },
    resource: {
      view: 'Xem nhân viên số, bộ xử lý và tài nguyên khác',
      manage: 'Tạo và sửa tài nguyên',
    },
    runtime: {
      operate: 'Chạy, gỡ lỗi và dừng',
    },
    provider_secret: {
      manage: 'Quản lý thông tin xác thực mô hình',
    },
    api_key: {
      manage: 'Quản lý khóa API',
    },
    audit: {
      view: 'Xem kiểm tra và nhật ký thao tác',
    },
    data: {
      export: 'Xuất dữ liệu',
    },
    billing_link: {
      manage: 'Quản lý liên kết thanh toán',
    },
  },
};
