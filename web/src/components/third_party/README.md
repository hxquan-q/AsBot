# Third-party code in the shared components

Parts of the shared layout and page components are adapted from the projects
below. Each adapted file starts with a header naming its source file, the
source commit, the license and what was changed for AsBot. No illustrations,
SVG artwork or logos were copied from any of them.

The employee workbench keeps its own list in
[`../../app/workbench/third_party/README.md`](../../app/workbench/third_party/README.md).

## shadcn-admin

- Repository: https://github.com/satnaing/shadcn-admin
- Commit: `de00d9aecf83d50a2aba9770fdf25c4811b39281`
- License: MIT, see [shadcn-admin/LICENSE](shadcn-admin/LICENSE)

| Source (`src/`)                                                                                   | AsBot file (`web/src/components/`) |
| ------------------------------------------------------------------------------------------------- | ---------------------------------- |
| `components/layout/nav-group.tsx`, `components/layout/types.ts`                                   | `layout/nav-group.tsx`             |
| the page heading of `features/apps/index.tsx`, `features/settings/components/content-section.tsx` | `page/page-header.tsx`             |
| the card grid of `features/apps/index.tsx`                                                        | `page/entity-card.tsx`             |

## paperclip

- Repository: https://github.com/paperclipai/paperclip
- Commit: `8275923605ff9d9d33930a08eb1f2b96dde46027`
- License: MIT, see [paperclip/LICENSE](paperclip/LICENSE)

| Source (`ui/src/`)          | AsBot file (`web/src/components/`) |
| --------------------------- | ---------------------------------- |
| `components/EmptyState.tsx` | `page/empty-state.tsx`             |

## AsBot's own components on shadcn/ui

These shared files are written for AsBot on the shadcn/ui primitives in
`web/src/components/ui/` (MIT, https://github.com/shadcn-ui/ui) and copy no
third-party source; their layout follows the reference pages measured in
`dev-docs/digital-employee/frontend-baseline.md`:

| AsBot file (`web/src/components/`)                    | Built on                                          |
| ----------------------------------------------------- | ------------------------------------------------- |
| `shell/app-shell.tsx`, `shell/shell-header.tsx`       | shadcn `sidebar` (provider and trigger)            |
| `shell/shell-sidebar.tsx`                             | shadcn `sidebar`, `avatar`, `button`               |
| `shell/brand.tsx`, `shell/shell-bar.ts`               | lucide icons; React context                        |
| `page/page-controls.tsx`                              | shadcn `input`; the assistant-ui `pressable` press |
| `employee-avatar/EmployeeAvatarPicker.tsx`            | shadcn `button`; the preset portraits              |

The preset portraits are AsBot's own generated images, see
[`../../app/workbench/third_party/README.md`](../../app/workbench/third_party/README.md#preset-avatars).
