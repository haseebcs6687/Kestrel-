import { Compass, X } from "lucide-react";
import { NavLink } from "react-router";
import { useOptionalAuth } from "@/app/auth";
import { getEnabledNavGroups, type NavGroup } from "@/app/nav";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface SidebarProps {
  collapsed?: boolean;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
  groups?: NavGroup[];
}

export function Sidebar({
  collapsed = false,
  mobileOpen = false,
  onCloseMobile,
  groups,
}: SidebarProps) {
  const auth = useOptionalAuth();
  const isAdmin = auth?.user?.role === "admin";
  const enabledGroups = getEnabledNavGroups(groups, { isAdmin });

  return (
    <div
      className={cn(
        "flex h-full flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width] duration-200",
        collapsed && !mobileOpen ? "w-[70px]" : "w-[250px]",
      )}
    >
      <div
        className={cn(
          "flex h-[70px] shrink-0 items-center border-b border-sidebar-border px-4",
          collapsed && !mobileOpen ? "justify-center" : "justify-between",
        )}
      >
        <NavLink
          to="/dashboard"
          className="flex items-center gap-2.5 font-semibold tracking-tight text-heading"
          aria-label="Kestrel home"
          onClick={onCloseMobile}
        >
          <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <Compass className="size-4" aria-hidden="true" />
          </span>
          {(!collapsed || mobileOpen) && <span className="text-base font-semibold">Kestrel</span>}
        </NavLink>
        {mobileOpen && onCloseMobile && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
          >
            <X className="size-4" aria-hidden="true" />
          </Button>
        )}
      </div>

      <nav aria-label="Main navigation" className="flex-1 overflow-y-auto px-2.5 py-4">
        <div className="space-y-5">
          {enabledGroups.map((group) => (
            <div key={group.id}>
              {(!collapsed || mobileOpen) && (
                <p className="mb-1.5 px-2.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                  {group.label}
                </p>
              )}
              <ul className="space-y-1">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <li key={item.id}>
                      <NavLink
                        to={item.to}
                        onClick={onCloseMobile}
                        title={collapsed && !mobileOpen ? item.label : undefined}
                        aria-label={collapsed && !mobileOpen ? item.label : undefined}
                        className={({ isActive }) =>
                          cn(
                            "flex items-center gap-3 rounded-md px-2.5 py-2 text-sm font-medium transition-colors",
                            collapsed && !mobileOpen && "justify-center px-0",
                            isActive
                              ? "bg-sidebar-active-bg text-sidebar-active-fg"
                              : "text-sidebar-foreground hover:bg-muted hover:text-heading",
                          )
                        }
                      >
                        <Icon className="size-4 shrink-0" aria-hidden="true" />
                        {(!collapsed || mobileOpen) && <span>{item.label}</span>}
                      </NavLink>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      </nav>
    </div>
  );
}
