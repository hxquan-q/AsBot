import { createContext, useContext, useEffect, useRef } from 'react';

/** False while a log view stays mounted behind another view. */
export const MonitoringVisibleContext = createContext(true);

export function useMonitoringVisible() {
  return useContext(MonitoringVisibleContext);
}

/** Calls `reload` when a hidden log view is shown again. */
export function useReloadWhenShown(reload: () => void) {
  const visible = useMonitoringVisible();
  const latestReload = useRef(reload);
  const wasHidden = useRef(false);
  useEffect(() => {
    latestReload.current = reload;
  });
  useEffect(() => {
    if (!visible) {
      wasHidden.current = true;
    } else if (wasHidden.current) {
      wasHidden.current = false;
      latestReload.current();
    }
  }, [visible]);
}
