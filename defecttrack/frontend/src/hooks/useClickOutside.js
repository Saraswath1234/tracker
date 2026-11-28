import { useEffect } from "react";

export function useClickOutside(ref, onOutside, active = true) {
  useEffect(() => {
    if (!active) return;
    const handle = (e) => ref.current && !ref.current.contains(e.target) && onOutside();
    const onKey = (e) => e.key === "Escape" && onOutside();
    document.addEventListener("mousedown", handle);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", handle);
      document.removeEventListener("keydown", onKey);
    };
  }, [ref, onOutside, active]);
}
