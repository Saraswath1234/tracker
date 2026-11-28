import { useCallback, useEffect, useState } from "react";
import { notificationService } from "../services/lookupService";

const POLL_MS = 30_000;

export function useNotifications() {
  const [items, setItems] = useState([]);
  const [unread, setUnread] = useState(0);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    try {
      const res = await notificationService.list(20);
      setItems(res.items);
      setUnread(res.unread_count);
      setError(null);
    } catch (e) {
      setError(e.message);
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, POLL_MS);
    // Refresh straight after any change in this tab, and when the tab regains focus.
    window.addEventListener("defecttrack:changed", load);
    window.addEventListener("focus", load);
    return () => {
      clearInterval(t);
      window.removeEventListener("defecttrack:changed", load);
      window.removeEventListener("focus", load);
    };
  }, [load]);

  const markRead = async (id) => {
    await notificationService.markRead(id);
    load();
  };
  const markAllRead = async () => {
    await notificationService.markAllRead();
    load();
  };

  return { items, unread, error, reload: load, markRead, markAllRead };
}
