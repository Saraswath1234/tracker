import { useAppData } from "../../context/AppDataContext";

// Colours always come from the priorities/statuses tables, so Settings changes apply everywhere.
function tint(hex, alpha) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

export function ColorBadge({ name, color }) {
  const c = /^#[0-9A-Fa-f]{6}$/.test(color || "") ? color : "#6B7A8C";
  return (
    <span
      className="inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium"
      style={{ backgroundColor: tint(c, 0.14), border: `1px solid ${tint(c, 0.35)}`, color: "rgb(var(--color-ink))" }}
    >
      {name}
    </span>
  );
}

export function PriorityBadge({ name }) {
  const { priorityByName } = useAppData();
  return <ColorBadge name={name} color={priorityByName[name]?.color} />;
}

export function SeverityBadge({ name }) {
  const { severityByName, priorityByName } = useAppData();
  return <ColorBadge name={name} color={severityByName?.[name]?.color || priorityByName[name]?.color} />;
}

export function StatusBadge({ name }) {
  const { statusByName } = useAppData();
  return <ColorBadge name={name} color={statusByName[name]?.color} />;
}
