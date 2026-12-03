import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Outlet } from "react-router";
import type { NavGroup } from "@/app/nav";
import { Sidebar } from "@/components/layout/Sidebar";
import { Topbar } from "@/components/layout/Topbar";
import { readStoredSidebar, writeStoredSidebar, type SidebarMode } from "@/lib/storage";

interface AppShellProps {
  children?: ReactNode;
  navGroups?: NavGroup[];
}

export function AppShell({ children, navGroups }: AppShellProps) {
  const [sidebarMode, setSidebarMode] = useState<SidebarMode>(() => readStoredSidebar());
  const [mobileOpen, setMobileOpen] = useState(false);
  const drawerRef = useRef<HTMLDivElement>(null);
  const mobileMenuButtonRef = useRef<HTMLButtonElement>(null);

  const collapsed = sidebarMode === "collapsed";

  const handleToggleCollapse = useCallback(() => {
    setSidebarMode((prev) => {
      const next: SidebarMode = prev === "collapsed" ? "expanded" : "collapsed";
      writeStoredSidebar(next);
      return next;
    });
  }, []);

  const handleCloseMobile = useCallback(() => {
    setMobileOpen(false);
    mobileMenuButtonRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!mobileOpen) return;

    const container = drawerRef.current;
    if (container) {
      const firstFocusable = container.querySelector<HTMLElement>(
        'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      firstFocusable?.focus();
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        handleCloseMobile();
        return;
      }

      if (event.key === "Tab" && drawerRef.current) {
        const focusables = Array.from(
          drawerRef.current.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (!first || !last) return;

        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [mobileOpen, handleCloseMobile]);

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground"
      >
        Skip to main content
      </a>

      <aside className="hidden lg:block lg:shrink-0">
        <Sidebar collapsed={collapsed} groups={navGroups} />
      </aside>

      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
        >
          <div
            className="fixed inset-0 bg-foreground/30 backdrop-blur-[1px]"
            aria-hidden="true"
            onClick={handleCloseMobile}
          />
          <div ref={drawerRef} className="relative z-50 flex h-full">
            <Sidebar mobileOpen onCloseMobile={handleCloseMobile} groups={navGroups} />
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar
          collapsed={collapsed}
          onToggleCollapse={handleToggleCollapse}
          onOpenMobileMenu={() => setMobileOpen(true)}
          mobileOpen={mobileOpen}
          mobileMenuButtonRef={mobileMenuButtonRef}
        />

        <main id="main-content" tabIndex={-1} className="flex-1 p-4 focus:outline-none lg:p-6">
          {children ?? <Outlet />}
        </main>
      </div>
    </div>
  );
}
