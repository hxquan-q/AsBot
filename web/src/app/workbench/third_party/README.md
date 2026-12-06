# Third-party code in the workbench

Parts of the employee workbench UI are adapted from the projects below. Each
adapted file starts with a header naming its source file, the source commit,
the license and what was changed for AsBot. No illustrations, SVG artwork or
logos were copied from either project.

## paperclip

- Repository: https://github.com/paperclipai/paperclip
- Commit: `8275923605ff9d9d33930a08eb1f2b96dde46027`
- License: MIT, see [paperclip/LICENSE](paperclip/LICENSE)

| Source (`ui/src/`)                                                                                | AsBot file (`web/src/app/workbench/`) |
| ------------------------------------------------------------------------------------------------- | ------------------------------------- |
| `components/Layout.tsx`, `components/Sidebar.tsx`, `components/SidebarAccountMenu.tsx`            | `layout.tsx`                          |
| `components/SidebarShell.tsx`                                                                     | `components/sidebar-shell.tsx`        |
| `components/SidebarNavItem.tsx`                                                                   | `components/sidebar-nav-item.tsx`     |
| `components/SidebarSection.tsx`                                                                   | `components/sidebar-section.tsx`      |
| `components/SidebarRecentTasks.tsx`                                                               | `components/task-list.tsx`            |
| `components/ChatComposer.tsx`                                                                     | `components/chat-composer.tsx`        |
| `components/AgentChatPicker.tsx`                                                                  | `components/employee-picker.tsx`      |
| `components/task-chat/TaskChatTurn.tsx`, `components/task-chat/TaskChatStatusPill.tsx`            | `components/task-turn.tsx`            |
| `components/task-chat/TaskChatToolCard.tsx`                                                       | `components/tool-row.tsx`             |
| `components/task-chat/TaskChatQueuedMessages.tsx`, `components/task-chat/TaskChatComposerBar.tsx` | `components/queued-messages.tsx`      |
| `components/task-chat/tool-taxonomy.ts`                                                           | `tool-taxonomy.ts`                    |

## StaffDeck

- Repository: https://github.com/OpenBMB/StaffDeck
- Commit: `8d8293284082dba7eb76181391dc2f9ee6de55f6`
- License: Apache License 2.0, see [staffdeck/LICENSE](staffdeck/LICENSE)

| Source (`frontend-enterprise/src/`)                                        | AsBot file (`web/src/app/workbench/`) |
| -------------------------------------------------------------------------- | ------------------------------------- |
| `pages/EmployeeGalleryPage.tsx`                                            | `bots/page.tsx`                       |
| `components/EmployeeCard.tsx`                                              | `components/employee-card.tsx`        |
| `pages/chat/components/ChatEmptyState.tsx`, `pages/chat/chatPageStyles.ts` | `components/employee-greeting.tsx`    |
| `pages/chat/components/ExecutionRecord.tsx`                                | `components/execution-record.tsx`     |

The adapted files are modified versions; their headers state the changes, as
section 4(b) of the Apache License 2.0 requires.
