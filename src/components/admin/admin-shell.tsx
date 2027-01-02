"use client";

import React, { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { MotionConfig } from "framer-motion";
import type { VerifiedAuthContextReady } from "@/lib/auth/rbac";
import { getAdminNavigation } from "@/lib/admin/navigation";
import type { AdminIdentity } from "@/lib/admin/staff/identity";
import { AdminSidebar } from "./admin-sidebar";
import { buildAdminBreadcrumbs } from "./admin-breadcrumbs";
import { AdminBreadcrumbs, AdminHeader } from "./admin-header";
import { AdminMobileNav } from "./admin-mobile-nav";
import { AdminNotifications } from "./admin-notifications";
import { AdminSearch } from "./admin-search";
import { useAdminAttention } from "./use-admin-attention";
import { usePendingSupport } from "./use-pending-support";
import { useAdminTheme } from "./use-admin-theme";
import styles from "./admin-shell.module.css";

const SIDEBAR_COLLAPSED_KEY = "gp-admin-sidebar-collapsed";

/** Remembers whether the operator keeps the sidebar as an icon rail. Read after hydration. */
function useSidebarCollapsed(): [boolean, () => void] {
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    try {
      setCollapsed(window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1");
    } catch {
      // Without storage the sidebar simply starts expanded.
    }
  }, []);
  const toggle = () => {
    setCollapsed((current) => {
      try {
        window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, current ? "0" : "1");
      } catch {
        // The choice still applies to this visit.
      }
      return !current;
    });
  };
  return [collapsed, toggle];
}

interface AdminShellProps {
  authContext: VerifiedAuthContextReady;
  identity: AdminIdentity;
  showSupportMenu: boolean;
  children: React.ReactNode;
}

export function AdminShell({ authContext, identity, showSupportMenu, children }: AdminShellProps) {
  const currentPath = usePathname();
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);
  const { theme, toggle } = useAdminTheme();
  const [sidebarCollapsed, toggleSidebar] = useSidebarCollapsed();

  const navItems = getAdminNavigation(authContext.permissions).filter(
    (item) => showSupportMenu || item.id !== "support-inbox"
  );
  // Inicio › section › sub-screen, so any level is one click away.
  const crumbs = buildAdminBreadcrumbs(navItems, currentPath);
  const attention = useAdminAttention();
  const pendingSupport = usePendingSupport(
    showSupportMenu && authContext.permissions.has("support:manage") ? authContext.authUserId : null
  );
  const badges = { ...attention?.badges, pendingSupport };

  return (
    <MotionConfig reducedMotion="user">
      <div className={styles.shell}>
        <a href="#admin-main-content" className={styles.skipLink}>
          Saltar al contenido principal
        </a>

        <div className={styles.layoutContainer}>
          <AdminSidebar
            navItems={navItems}
            currentPath={currentPath}
            collapsed={sidebarCollapsed}
            onToggleCollapsed={toggleSidebar}
            badges={badges}
          />

          <div className={styles.mainWrapper}>
            <AdminHeader
              onOpenMobileNav={() => setIsMobileNavOpen(true)}
              isMobileNavOpen={isMobileNavOpen}
              triggerRef={menuButtonRef}
              theme={theme}
              onToggleTheme={toggle}
              identity={identity}
              roles={authContext.roles}
              search={<AdminSearch navItems={navItems} />}
              notifications={<AdminNotifications attention={attention} />}
            />

            {/*
              Screen transitions live in app/admin/(protected)/template.tsx. Keying a wrapper
              here by pathname remounted the router's own segment tree on every navigation,
              which could leave the new screen blank until a full reload.
            */}
            <main id="admin-main-content" className={styles.mainContent} tabIndex={-1}>
              <AdminBreadcrumbs crumbs={crumbs} />
              {children}
            </main>
          </div>
        </div>

        <AdminMobileNav
          isOpen={isMobileNavOpen}
          onClose={() => setIsMobileNavOpen(false)}
          navItems={navItems}
          currentPath={currentPath}
          triggerRef={menuButtonRef}
          badges={badges}
        />
      </div>
    </MotionConfig>
  );
}
