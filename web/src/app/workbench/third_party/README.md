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
| `components/Layout.tsx`, `components/Sidebar.tsx`, `components/SidebarAccountMenu.tsx`                                                      | `layout.tsx`                          |
| `components/SidebarShell.tsx`                                                                                                               | `components/sidebar-shell.tsx`        |
| `components/SidebarNavItem.tsx`                                                                                                             | `components/sidebar-nav-item.tsx`     |
| `components/SidebarSection.tsx`                                                                                                             | `components/sidebar-section.tsx`      |
| `components/SidebarRecentTasks.tsx`, `components/ToolbarSearch.tsx`                                                                         | `components/task-list.tsx`            |
| `components/ChatComposer.tsx`                                                                                                               | `components/chat-composer.tsx`        |
| `components/AgentChatPicker.tsx`                                                                                                            | `components/employee-picker.tsx`      |
| `components/task-chat/TaskChatTurn.tsx`, `components/task-chat/TaskChatStatusPill.tsx`                                                      | `components/task-turn.tsx`            |
| `components/task-chat/TaskChatStatusPill.tsx` (`elapsedLabel`)                                                                              | `turn-summary.ts`                     |
| `components/task-chat/TaskChatToolCard.tsx`                                                                                                 | `components/tool-row.tsx`             |
| `components/task-chat/TaskChatQueuedMessages.tsx`, `components/task-chat/TaskChatComposerBar.tsx`                                           | `components/queued-messages.tsx`      |
| `components/task-chat/tool-taxonomy.ts`                                                                                                     | `tool-taxonomy.ts`                    |
| `lib/csv-preview.ts`, `lib/html-preview.ts`, `components/FileViewerSheet.tsx`                                                               | `artifacts.ts`                        |
| `components/ArtifactFileChip.tsx`                                                                                                           | `components/artifact-card.tsx`        |
| `components/AgentBubbleActionRow.tsx`, `components/OutputFeedbackButtons.tsx`, `components/CopyText.tsx`, `lib/use-copy-action.ts`          | `components/reply-actions.tsx`        |
| `components/ArtifactsPanel.tsx`                                                                                                             | `components/artifact-list.tsx`        |
| `components/FileViewerSheet.tsx`, `components/CsvPreview.tsx`, `components/HtmlArtifactPreview.tsx`, `components/FilePreviewModeToggle.tsx` | `components/artifact-viewer.tsx`      |
| `components/ScheduleEditor.tsx`                                                                                                             | `components/schedule-editor.tsx`      |
| `components/RoutineList.tsx`                                                                                                                | `components/schedule-list.tsx`        |
| `components/ArtifactsPanel.tsx`                                                                                                             | `files/page.tsx`                      |
| `pages/ProfileSettings.tsx`                                                                                                                 | `components/settings-dialog.tsx`      |
| `pages/BoardChat.tsx` (suggestion chips)                                                                                                    | `components/starter-prompts.tsx`      |
| `components/QuotaBar.tsx`                                                                                                                   | `components/quota-bar.tsx`            |
| `pages/agent-skills/AgentSkillRow.tsx`                                                                                                      | `components/bot-capabilities.tsx`     |
| `components/CommandPalette.tsx`                                                                                                             | `components/command-palette.tsx`      |

## StaffDeck

- Repository: https://github.com/OpenBMB/StaffDeck
- Commit: `8d8293284082dba7eb76181391dc2f9ee6de55f6`
- License: Apache License 2.0, see [staffdeck/LICENSE](staffdeck/LICENSE)

| Source (`frontend-enterprise/src/`)                                                  | AsBot file (`web/src/app/workbench/`)                   |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------- |
| `pages/EmployeeGalleryPage.tsx`                                                      | `bots/page.tsx`                                         |
| `components/EmployeeCard.tsx`                                                        | `components/employee-card.tsx`                          |
| `pages/chat/components/ChatEmptyState.tsx`, `pages/chat/chatPageStyles.ts`           | `components/employee-greeting.tsx`                      |
| `pages/chat/components/ExecutionRecord.tsx`                                          | `components/execution-record.tsx`                       |
| `pages/chat/components/HarnessArtifactDownloads.tsx`, `pages/chat/chatPageStyles.ts` | `components/artifact-card.tsx`                          |
| `pages/scheduled-tasks/StatusBadge.tsx`, `pages/scheduled-tasks/shared.ts`           | `components/status-badge.tsx`                           |
| `pages/scheduled-tasks/ScheduledTaskEditorPage.tsx`                                  | `components/schedule-editor.tsx`                        |
| `pages/scheduled-tasks/TaskActionsMenu.tsx`                                          | `components/schedule-list.tsx`                          |
| `pages/dashboard/ScheduledTasksTab.tsx`                                              | `components/schedule-runs.tsx`                          |
| `pages/dashboard/ConversationLogsTab.tsx`                                            | `../home/employees/ActivityTab.tsx` (the admin console) |

The adapted files are modified versions; their headers state the changes, as
section 4(b) of the Apache License 2.0 requires.

## assistant-ui

- Repository: https://github.com/assistant-ui/assistant-ui
- Source: its shadcn registry components, matching `@assistant-ui/react`
  0.15.38 and `@assistant-ui/react-markdown` 0.14.26 in `web/package.json`
- License: MIT, see [`web/src/components/assistant-ui/LICENSE`](../../../components/assistant-ui/LICENSE)

The registry files are kept outside the workbench, in
`web/src/components/assistant-ui/`, without per-file headers:

| File                               | Used for                                                          |
| ---------------------------------- | ----------------------------------------------------------------- |
| `elements/markdown-text.tsx`       | Reply Markdown; its copy button label is `workbench.thread.copy`. |
| `elements/tooltip-icon-button.tsx` | The copy button in code blocks.                                   |
| `hooks/use-copy-to-clipboard.ts`   | Copying a code block.                                             |
| `assistant-ui.css`                 | Imports `tw-shimmer` for the running-turn shimmer.                |
