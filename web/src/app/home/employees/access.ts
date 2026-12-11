import { useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useCanSeeRoles } from '@/app/home/digital-employees/hooks';
import { systemInfo, useCurrentWorkspace } from '@/app/infra/http';

/** What the member may see and change on the People and the Roles pages. */
export function usePeopleAccess() {
  const workspace = useCurrentWorkspace();
  const permissions = workspace?.permissions ?? [];
  return {
    /** Business people, their departments and roles; local deployments only. */
    manageEmployees: useCanSeeRoles(),
    /** Admin members; a single-admin instance has only its administrator. */
    viewMembers:
      permissions.includes('member.view') && !systemInfo.single_admin,
    inviteMembers: permissions.includes('member.invite'),
    updateMemberRoles: permissions.includes('member.update_role'),
    removeMembers: permissions.includes('member.remove'),
  };
}

/** The value of a list row's `data-return-key`, which the list focuses on return. */
export function returnKey(param: string, id: string): string {
  return `${param}:${id}`;
}

/**
 * A list whose records open as a detail page in the URL (`?<param>=<id>`).
 * Coming back restores the list's scroll position and focuses the row the
 * detail was opened from; the list's own filters stay in the URL.
 */
export function useListDetail({
  params,
  detailOpen,
  ready,
}: {
  /** The URL parameters that open a detail. */
  params: readonly string[];
  detailOpen: boolean;
  /** Whether the list has rendered its rows. */
  ready: boolean;
}) {
  const [, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const scroller = useRef<HTMLDivElement>(null);
  const saved = useRef<{ scroll: number; key: string } | null>(null);

  function open(param: string, id: string) {
    saved.current = {
      scroll: scroller.current?.scrollTop ?? 0,
      key: returnKey(param, id),
    };
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.set(param, id);
        return next;
      },
      { state: { fromList: true } },
    );
  }

  function close() {
    // Opened from the list: going back keeps the browser history tidy.
    if ((location.state as { fromList?: boolean } | null)?.fromList) {
      navigate(-1);
      return;
    }
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        for (const param of params) next.delete(param);
        return next;
      },
      { replace: true },
    );
  }

  useLayoutEffect(() => {
    const target = saved.current;
    if (detailOpen || !ready || !target) return;
    saved.current = null;
    if (scroller.current) scroller.current.scrollTop = target.scroll;
    document
      .querySelector<HTMLElement>(
        `[data-return-key="${CSS.escape(target.key)}"]`,
      )
      ?.focus({ preventScroll: true });
  }, [detailOpen, ready]);

  return { scroller, open, close };
}
