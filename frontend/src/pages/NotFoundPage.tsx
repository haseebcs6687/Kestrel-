import { Compass } from "lucide-react";
import { Link } from "react-router";
import { EmptyState } from "@/components/common/EmptyState";
import { Button } from "@/components/ui/button";

export function NotFoundPage() {
  return (
    <main className="mx-auto max-w-lg px-4 py-12">
      <EmptyState
        icon={Compass}
        title="Page not found"
        description="The page you requested does not exist or has not been enabled yet."
        action={
          <Button asChild variant="primary" size="md">
            <Link to="/dashboard">Back to Dashboard</Link>
          </Button>
        }
      />
    </main>
  );
}
