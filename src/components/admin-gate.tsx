import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { ShieldAlert } from "lucide-react";
import { useIsAdmin } from "@/hooks/use-is-admin";

// Renders children only for admins. UI convenience only: the data itself is
// protected by row-level security.
export function AdminGate({ children }: { children: ReactNode }) {
  const { isAdmin, isLoading } = useIsAdmin();
  if (isLoading) return <div className="grid min-h-[50vh] place-items-center text-muted-foreground">Loading…</div>;
  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-md p-10 text-center">
        <ShieldAlert className="mx-auto mb-3 h-10 w-10 text-muted-foreground" />
        <h1 className="text-lg font-semibold">Not authorized</h1>
        <p className="mt-1 text-sm text-muted-foreground">This page is restricted to admin accounts.</p>
        <Link to="/dashboard" className="mt-4 inline-block text-sm text-primary underline">Back to dashboard</Link>
      </div>
    );
  }
  return <>{children}</>;
}
