import type * as React from 'react';
import {
  Sidebar,
  SidebarContent,
  SidebarHeader,
  SidebarRail,
} from '@/components/ui/sidebar';
import { ThreadList } from '@/components/assistant-ui/elements/thread-list.aui';

// AsBot: the upstream header link to assistant-ui.com and the GitHub footer
// are replaced by a `header` slot for the host page.
export function ThreadListSidebar({
  header,
  ...props
}: React.ComponentProps<typeof Sidebar> & { header?: React.ReactNode }) {
  return (
    <Sidebar {...props}>
      {header && (
        <SidebarHeader className="aui-sidebar-header mb-2 border-b">
          {header}
        </SidebarHeader>
      )}
      <SidebarContent className="aui-sidebar-content px-2">
        <ThreadList />
      </SidebarContent>
      {props.collapsible !== 'none' && <SidebarRail />}
    </Sidebar>
  );
}
