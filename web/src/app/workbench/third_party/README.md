# Third-party code in the workbench

Parts of the employee workbench UI are adapted from the projects below. Each
adapted file starts with a header naming its source file, the source commit,
the license and what was changed for AsBot. No illustrations, SVG artwork or
logos were copied from any of them.

## paperclip

- Repository: https://github.com/paperclipai/paperclip
- Commit: `8275923605ff9d9d33930a08eb1f2b96dde46027`
- License: MIT, see [paperclip/LICENSE](paperclip/LICENSE)

| Source (`ui/src/`)                                                                                                                          | AsBot file (`web/src/app/workbench/`) |
| ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| `components/Sidebar.tsx`, `components/SidebarAccountMenu.tsx` (sidebar content)                                                             | `layout.tsx`                          |
| `components/SidebarShell.tsx`                                                                                                               | `components/sidebar-shell.tsx`        |
| `components/SidebarNavItem.tsx`                                                                                                             | `components/sidebar-nav-item.tsx`     |
| `components/SidebarSection.tsx`                                                                                                             | `components/sidebar-section.tsx`      |
| `components/SidebarRecentTasks.tsx`, `components/ToolbarSearch.tsx`                                                                         | `components/task-list.tsx`            |
| `components/ChatComposer.tsx`                                                                                                               | `components/chat-composer.tsx`        |
| `components/AgentChatPicker.tsx`                                                                                                            | `components/employee-picker.tsx`      |
| `components/task-chat/TaskChatStatusPill.tsx` (`elapsedLabel`)                                                                              | `turn-summary.ts`                     |
| `components/task-chat/TaskChatQueuedMessages.tsx`, `components/task-chat/TaskChatComposerBar.tsx`                                           | `components/queued-messages.tsx`      |
| `components/task-chat/tool-taxonomy.ts` (MCP name parsing)                                                                                  | `tool-taxonomy.ts`                    |
| `lib/csv-preview.ts`, `lib/html-preview.ts`, `components/FileViewerSheet.tsx`                                                               | `artifacts.ts`                        |
| `components/ArtifactFileChip.tsx`                                                                                                           | `components/artifact-card.tsx`        |
| `components/AgentBubbleActionRow.tsx`, `components/OutputFeedbackButtons.tsx`, `components/CopyText.tsx`, `lib/use-copy-action.ts`          | `components/reply-actions.tsx`        |
| `components/ArtifactsPanel.tsx`                                                                                                             | `components/artifact-list.tsx`        |
| `components/FileViewerSheet.tsx`, `components/CsvPreview.tsx`, `components/HtmlArtifactPreview.tsx`, `components/FilePreviewModeToggle.tsx` | `components/artifact-viewer.tsx`      |
| `components/ScheduleEditor.tsx`                                                                                                             | `components/schedule-editor.tsx`      |
| `components/RoutineList.tsx`                                                                                                                | `components/schedule-list.tsx`        |
| `components/ArtifactsPanel.tsx`                                                                                                             | `files/page.tsx`                      |
| `pages/ProfileSettings.tsx`                                                                                                                 | `components/settings-dialog.tsx`      |
| `components/QuotaBar.tsx`                                                                                                                   | `components/quota-bar.tsx`            |
| `pages/agent-skills/AgentSkillRow.tsx`                                                                                                      | `components/bot-capabilities.tsx`     |
| `components/CommandPalette.tsx`                                                                                                             | `components/command-palette.tsx`      |

## StaffDeck

- Repository: https://github.com/OpenBMB/StaffDeck
- Commit: `8d8293284082dba7eb76181391dc2f9ee6de55f6`
- License: Apache License 2.0, see [staffdeck/LICENSE](staffdeck/LICENSE)

| Source (`frontend-enterprise/src/`)                                                   | AsBot file (`web/src/app/workbench/`)                              |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `pages/EmployeeGalleryPage.tsx`                                                       | `bots/page.tsx`                                                    |
| `components/EmployeeCard.tsx`                                                         | `components/employee-card.tsx`                                     |
| `pages/EmployeeProfilePage.tsx`, `pages/chat/chatPageStyles.ts` (`CHAT_EMPTY_STAT_*`) | `bots/detail/page.tsx`                                             |
| `pages/chat/components/ExecutionRecord.tsx`                                           | `components/execution-record.tsx`                                  |
| `pages/chat/chatPageStyles.ts` (`CHAT_FEEDBACK_*`)                                    | `components/reply-actions.tsx`                                     |
| `pages/chat/components/HarnessArtifactDownloads.tsx`, `pages/chat/chatPageStyles.ts`  | `components/artifact-card.tsx`                                     |
| `pages/scheduled-tasks/StatusBadge.tsx`, `pages/scheduled-tasks/shared.ts`            | `components/status-badge.tsx`                                      |
| `pages/scheduled-tasks/ScheduledTaskEditorPage.tsx`                                   | `components/schedule-editor.tsx`                                   |
| `pages/scheduled-tasks/TaskActionsMenu.tsx`                                           | `components/schedule-list.tsx`                                     |
| `pages/dashboard/ScheduledTasksTab.tsx`                                               | `components/schedule-runs.tsx`, `components/schedule-overview.tsx` |
| `pages/dashboard/ConversationLogsTab.tsx`                                             | `../home/employees/ActivityTab.tsx` (the admin console)            |
| `pages/LoginPage.tsx`, `components/AppHeader.tsx` (the header bar)                    | `../login/page.tsx` (the shared login page)                        |

The adapted files are modified versions; their headers state the changes, as
section 4(b) of the Apache License 2.0 requires.

## assistant-ui

- Repository: https://github.com/assistant-ui/assistant-ui
- Source: its shadcn registry components, matching `@assistant-ui/react`
  0.15.38 and `@assistant-ui/react-markdown` 0.14.26 in `web/package.json`
- License: MIT, see [`web/src/components/assistant-ui/LICENSE`](../../../components/assistant-ui/LICENSE)

The registry files are kept outside the workbench, in
`web/src/components/assistant-ui/`. The unmodified ones
(`collapsible-root.tsx`, `use-copy-to-clipboard.ts`) have no per-file header; the modified ones name their registry item and
changes in a header:

| File                                 | Registry item               | Used for                                                                                                                                                                |
| ------------------------------------ | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `elements/markdown-text.tsx`         | `markdown-text`             | Reply and reasoning Markdown; its copy button label is `workbench.thread.copy`, table headers do not wrap, images are not loaded, and links open in a new tab.          |
| `elements/tooltip-icon-button.tsx`   | `tooltip-icon-button`       | Every icon button of the task page: reply actions, composer, scroll to bottom, code-block copy; the press stops under reduced motion.                                   |
| `elements/collapsible-root.tsx`      | `elements-collapsible-root` | The Radix collapsible under the tool groups, tool calls and reasoning.                                                                                                  |
| `elements/tool-group.aui.tsx`        | `tool-group`                | A reply's run of tool calls; without the deprecated `ToolGroup` wrapper.                                                                                                |
| `elements/tool-fallback.aui.tsx`     | `tool-fallback`             | The parts of a tool call; without the error part and the approval and question controls; a call left open by an interrupted run reads "interrupted"; labels translated. |
| `elements/reasoning.tsx`             | `elements-reasoning`        | The reasoning disclosure with its live preview.                                                                                                                         |
| `elements/reasoning.aui.tsx`         | `reasoning`                 | The scroll-locked reasoning root and the reasoning part; without the deprecated `ReasoningGroup` wrapper.                                                               |
| `utils/useIsomorphicLayoutEffect.ts` | `elements-reasoning`        | The reasoning root's layout effect.                                                                                                                                     |
| `hooks/use-copy-to-clipboard.ts`     | `use-copy-to-clipboard`     | Copying a code block.                                                                                                                                                   |
| `assistant-ui.css`                   | the items' `css` field      | `tw-shimmer` for running labels; the `data-open`/`data-closed` variants and collapsible keyframes of the tool groups, calls and reasoning.                              |

All registry items are those served at `https://r.assistant-ui.com/<item>.json`
for `@assistant-ui/react` 0.15.38. In the modified copies the registry's
easing curve is the WebUI's `ease-standard` token, presses take its 150ms
timing, and reduced motion also stops the spinners, presses and open and close
animations.

The thread's markup and classes, from the registry `thread.tsx`,
`tool-fallback.tsx` and `attachment.tsx`, are copied into these workbench
files, each naming its registry source in its header:

| Registry part                                                                                                                                           | AsBot file (`web/src/app/workbench/`)                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `Thread` root, viewport, message group, footer, `UserMessage`, `AssistantMessage`, `ThreadLoadEarlier`, `ThreadScrollToBottom`, `ThreadHistorySkeleton` | `tasks/page.tsx`                                                             |
| `AssistantMessage` grouped parts (chain of thought, tool group, reasoning, text, pending indicator)                                                     | `components/reply-parts.tsx`                                                 |
| `ToolFallback` composition                                                                                                                              | `components/tool-call.tsx`                                                   |
| `AssistantActionBar`                                                                                                                                    | `components/reply-actions.tsx`                                               |
| `Composer`, `ComposerAction`, attachment tile                                                                                                           | `components/chat-composer.tsx`                                               |
| welcome suggestions, `pressable`                                                                                                                        | `components/starter-prompts.tsx`, `page.tsx`, `components/employee-card.tsx` |

## shadcn/ui

- Repository: https://github.com/shadcn-ui/ui
- License: MIT
- The primitives in `web/src/components/ui/` (button, dialog, alert dialog,
  dropdown menu, popover, tooltip, tabs, switch, skeleton, sidebar, sheet,
  input) are the shadcn/ui components the WebUI already ships; the workbench
  uses them as they are, with its classes passed in. Two shared changes were
  made on 2026-12-08: the dialog overlay animates for 200ms like the dialog
  content (a dialog reopened while closing otherwise had the overlay above
  its content), and `cn()` in `web/src/lib/utils.ts` registers the font sizes
  and shadows `global.css` adds, so tailwind-merge keeps them.
- `web/src/components/ui/empty.tsx` is the new-york-v4 `empty` item, taken on
  2026-12-07 and modified as its header states (soft card frame, cobalt icon
  tile, the lead-size title). `web/src/components/page/empty-state.tsx`
  composes it into the empty, nothing-found and failed states of the
  workbench and the admin pages.

## Fonts

- Inter (https://rsms.me/inter/), the variable build packaged as the npm
  dependency `@fontsource-variable/inter` 5.3.1 (`web/package.json`), imported
  once in `web/src/main.tsx` and served from the WebUI build.
- License: SIL Open Font License 1.1, see [inter/LICENSE](inter/LICENSE)
  (copied from the package).
- Used for Latin letters and figures across the WebUI (`--font-sans` in
  `web/src/app/global.css`); Chinese, Japanese and Thai text uses the system
  fonts listed after it.

## Preset avatars

The eight portraits in `web/src/app/assets/employee-avatars/` were generated
for AsBot with an image-generation model as part of the approved cobalt
design (wb4), cut from one generated sheet and saved as WebP. No third-party
artwork, logo or product image is part of them.
