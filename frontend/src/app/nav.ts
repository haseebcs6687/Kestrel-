import {
  Activity,
  Bell,
  Clock,
  DollarSign,
  FileText,
  KeyRound,
  LayoutDashboard,
  Server,
  Settings,
  Users,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  id: string;
  label: string;
  to: string;
  icon: LucideIcon;
  enabled: boolean;
  adminOnly?: boolean;
}

export interface NavGroup {
  id: string;
  label: string;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    id: "menu",
    label: "MENU",
    items: [
      {
        id: "dashboard",
        label: "Dashboard",
        to: "/dashboard",
        icon: LayoutDashboard,
        enabled: true,
      },
      {
        id: "usage",
        label: "Usage",
        to: "/usage",
        icon: Activity,
        enabled: false,
      },
      {
        id: "costs",
        label: "Costs",
        to: "/costs",
        icon: DollarSign,
        enabled: false,
      },
      {
        id: "performance",
        label: "Performance",
        to: "/performance",
        icon: Clock,
        enabled: false,
      },
      {
        id: "alerts",
        label: "Alerts",
        to: "/alerts",
        icon: Bell,
        enabled: false,
      },
    ],
  },
  {
    id: "configure",
    label: "CONFIGURE",
    items: [
      {
        id: "providers",
        label: "Providers",
        to: "/providers",
        icon: Server,
        enabled: false,
      },
      {
        id: "api-keys",
        label: "API Keys",
        to: "/api-keys",
        icon: KeyRound,
        enabled: true,
        adminOnly: true,
      },
      {
        id: "pricing",
        label: "Pricing",
        to: "/pricing",
        icon: DollarSign,
        enabled: true,
      },
      {
        id: "users",
        label: "Users",
        to: "/users",
        icon: Users,
        enabled: false,
      },
    ],
  },
  {
    id: "admin",
    label: "ADMIN",
    items: [
      {
        id: "audit-log",
        label: "Audit Log",
        to: "/audit-logs",
        icon: FileText,
        enabled: false,
      },
      {
        id: "settings",
        label: "Settings",
        to: "/settings",
        icon: Settings,
        enabled: false,
      },
    ],
  },
];

export function getEnabledNavGroups(
  groups: NavGroup[] = NAV_GROUPS,
  options: { isAdmin?: boolean } = {},
): NavGroup[] {
  return groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => item.enabled && (!item.adminOnly || options.isAdmin)),
    }))
    .filter((group) => group.items.length > 0);
}
