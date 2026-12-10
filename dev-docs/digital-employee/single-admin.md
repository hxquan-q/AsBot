# 单管理员：成员与邀请收口

读者：在 AsBot 仓库上开发的人和代码代理。AsBot 本地部署 = 单租户、单管理员、员工由管理员开号并分配角色；本文记录这个开关的实现和取舍。用户可见的说明在 `docs/*/usage/platforms/bizsystem.mdx`。

## 摘要

`workspace.single_admin` 默认 true：成员和邀请在本地不可见、不可调用；员工由管理员在**员工**页开号。上游的成员代码、表、路由全部保留，Cloud 模式行为不变。2026-12-10 落地。

## 开关语义

| 值 | 行为 |
| --- | --- |
| 缺省（含已有部署未写该键） | 单管理员：`brand.single_admin` 返回 True |
| `true` | 同上 |
| `false`（`WORKSPACE__SINGLE_ADMIN=false`） | 恢复上游多人工作区：成员、邀请、`/home/settings/members` 全部可用 |

- 判定函数 `single_admin(config)` 在 `src/langbot/pkg/utils/brand.py`，写法和 `space_enabled` 一致：只有显式 `False` 才放开。
- 默认值在 `src/langbot/pkg/core/stages/load_config.py` 的 `_RUNTIME_POLICY_DEFAULTS`（`'workspace': {'single_admin': True}`），已有部署不改 `data/config.yaml` 也生效；模板 `src/langbot/templates/config.yaml` 有同名注释项。
- `/system/info` 新增 `single_admin` 字段（Cloud 恒 false）；前端 `systemInfo.single_admin` 缺省 true。

## 收口的三处

1. **服务层守卫**（`src/langbot/pkg/workspace/collaboration.py`）：`create_invitation`、`accept_invitation` 和 `inspect_invitation` 开头调 `_require_invitations_allowed()`，本地且单管理员时抛 `SingleAdminError`（`MembershipPermissionError` 子类，code `single_admin`，HTTP 403）。守卫在服务层而不是 HTTP 路由：`auxiliary.py` 的 `workspace.invitation.create` 操作和接受页的注册流程绕过守卫路由直达服务，助手和插件也调得到；接受页先 `inspect_invitation` 再建账号，所以 inspect 也要拦，否则未知令牌会先报 `invitation_invalid`。Cloud 的 `multi_workspace_enabled` 策略不受影响。
2. **HTTP 能力位**（`groups/user.py` 的 `/account-info`）：`invitation_registration_enabled = not cloud_mode and not single_admin`。
3. **前端**：
   - `SettingsDialog.tsx` 的 `useSettingsNavItems` 过滤掉 members 项，`SettingsSectionPanel` 的 `case 'members'` 返回 null，弹窗的 forbidden-section 重定向到 workspace；`/home/settings/members` 由 `home/settings/page.tsx` 既有的“未知节重定向到 navItems[0]”落到 workspace。
   - `?action=showWorkspaceMembers` 深链：`SettingsDialog` 打开后同样被 forbidden-section 重定向到 workspace 节。
   - 邀请接受页 `invitations/accept/page.tsx`：注册关闭时不渲染表单，显示“本实例由管理员统一开号”。
   - `WorkspaceMembersPanel.tsx` 保留不动，仅变为不可达（`workspace-switcher-layout.test.mjs:30` 仍断言它保留 `workspace.inviteMember`）。

## 开号闭环

**员工**页页头新增**新建员工**（`NewEmployeeDialog.tsx`）：工号、姓名必填，部门、员工角色多选，密码可留空自动生成。提交顺序 `createWorkbenchAccount` → `setWorkbenchEmployeeDepartment` → `setWorkbenchEmployeeRoles`；部门或角色设置失败只警告，账号仍然成立。后端不改：`workbench_account.py` 的 `create_account` 在员工记录不存在时用 `user_name` 隐式建档。生成密码走既有 `PasswordRevealDialog`，只显示一次。

**无角色零可见**：新建数字员工的 `employee_access` 固定为 `assigned`（`service/bot.py:1350`），所以没有角色的员工看不到任何数字员工；对话框里角色未勾选时显示提示“该员工暂时看不到任何数字员工”。

## 升级和代价

- 已有多成员部署升级后现有成员不被踢出：守卫只拦新的邀请和接受，`workspace_memberships` 行不动；`single_admin=false` 可整体恢复。
- 唯一代价：管理员密码丢失只能靠 system.recovery_key（`groups/user.py` 的 reset-password 路由），没有第二个成员可以接手。
- MES 首次进入自动登记员工保留，与管理员手动开号并存：登记只建 `bizsystem_employees` 行，开号才建账号。

## 范围外

Cloud 多工作区与 Space；删除 `workspace_memberships` 或邀请路由；员工角色接替机器人 `employee_access` 语义。

## 验证

- 单测：`tests/unit_tests/utils/test_brand_space_switch.py`（缺省、显式 true、显式 false）、`tests/unit_tests/workspace/test_workspace_collaboration.py`（服务层守卫、显式 false 放行）。
- 集成：`tests/integration/api/test_workspaces.py` 的 fixture 加 `single_admin: False` 保住上游邀请用例，另两条断言单管理员下创建/接受邀请返回 403 `single_admin`。
- e2e：`web/tests/e2e/single-admin.spec.ts`（members 隐藏、multi-member 保留、新建员工回显一次性密码、新工号登录工作台只见授权数字员工）。