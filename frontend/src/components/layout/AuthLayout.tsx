import { Compass } from "lucide-react";
import type { ReactNode } from "react";
import { ThemeToggle } from "@/components/common/ThemeToggle";
import { Card, CardContent } from "@/components/ui/card";

interface AuthLayoutProps {
  children: ReactNode;
  footer?: ReactNode;
}

export function AuthLayout({ children, footer }: AuthLayoutProps) {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <header className="flex items-center justify-end px-4 py-4 sm:px-6">
        <ThemeToggle />
      </header>

      <main className="flex flex-1 flex-col items-center justify-center px-4 pb-12">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 flex size-11 items-center justify-center rounded-md bg-primary text-primary-foreground shadow-card">
            <Compass className="size-6" aria-hidden="true" />
          </div>
          <p className="text-xl font-semibold tracking-tight text-heading">Kestrel</p>
          <p className="mt-1 text-sm text-muted-foreground">
            LLM observability and cost control center
          </p>
        </div>

        <Card className="w-full max-w-md">
          <CardContent className="pt-6">{children}</CardContent>
        </Card>

        {footer && <div className="mt-5 text-center text-sm text-muted-foreground">{footer}</div>}
      </main>
    </div>
  );
}
