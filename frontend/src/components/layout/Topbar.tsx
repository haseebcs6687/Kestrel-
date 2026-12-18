import { Menu, PanelLeftClose, PanelLeftOpen, UserRound } from "lucide-react";
import type { RefObject } from "react";
import { useOptionalAuth } from "@/app/auth";
import { ThemeToggle } from "@/components/common/ThemeToggle";
import { NotificationBell } from "@/components/layout/NotificationBell";
import { UserMenu } from "@/components/layout/UserMenu";
import { Button } from "@/components/ui/button";

interface TopbarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  onOpenMobileMenu: () => void;
  mobileOpen: boolean;
  mobileMenuButtonRef?: RefObject<HTMLButtonElement | null>;
}

export function Topbar({
  collapsed,
  onToggleCollapse,
  onOpenMobileMenu,
  mobileOpen,
  mobileMenuButtonRef,
}: TopbarProps) {
  const auth = useOptionalAuth();
  const isAuthenticated = auth?.status === "authenticated" && auth.user !== null;

  return (
    <header className="flex h-[70px] shrink-0 items-center justify-between border-b border-border bg-topbar px-4 text-topbar-foreground lg:px-6">
      <div className="flex items-center gap-2">
        <Button
          ref={mobileMenuButtonRef}
          type="button"
          variant="ghost"
          size="icon"
          className="lg:hidden"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          aria-expanded={mobileOpen}
        >
          <Menu className="size-4" aria-hidden="true" />
        </Button>

        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="hidden lg:inline-flex"
          onClick={onToggleCollapse}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-expanded={!collapsed}
        >
          {collapsed ? (
            <PanelLeftOpen className="size-4" aria-hidden="true" />
          ) : (
            <PanelLeftClose className="size-4" aria-hidden="true" />
          )}
        </Button>
      </div>

      <div className="flex items-center gap-3">
        <ThemeToggle />
        {isAuthenticated ? (
          <>
            <NotificationBell />
            <UserMenu />
          </>
        ) : (
          <div className="flex items-center gap-2 rounded-md border border-border bg-muted px-3 py-1.5 text-xs font-medium text-muted-foreground">
            <UserRound className="size-3.5 shrink-0" aria-hidden="true" />
            <span>Not signed in</span>
          </div>
        )}
      </div>
    </header>
  );
}
