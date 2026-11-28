import { ShieldOff, SearchX } from "lucide-react";
import { Link } from "react-router-dom";
import { EmptyState } from "../components/ui/States";

const backLink = (
  <Link to="/dashboard" className="text-sm font-medium text-brand-600 hover:text-brand-700">Go to dashboard</Link>
);

export function ForbiddenPage() {
  return (
    <div className="card">
      <EmptyState icon={ShieldOff} title="Your role can't open this page" action={backLink}>
        Ask your test lead if you need access.
      </EmptyState>
    </div>
  );
}

export function NotFoundPage() {
  return (
    <div className="card">
      <EmptyState icon={SearchX} title="This page doesn't exist" action={backLink}>
        Check the address, or use the menu on the left.
      </EmptyState>
    </div>
  );
}
