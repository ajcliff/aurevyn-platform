"use client";

import { ReactNode, useEffect, useRef, useState } from "react";
import { useParams, usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { getOrgRuntime } from "@/lib/runtime/getOrgRuntime";
import { getMyMembership, type MyMembership } from "@/lib/runtime/getMyMembership";
import { EngineProvider } from "@/lib/runtime/EngineContext";
import { PageHeaderProvider, usePageHeader } from "@/lib/runtime/PageHeaderContext";
import type { Organization, InstalledEngine } from "@/lib/runtime/models";
import { getOrgNotifications, type OrgNotification } from "@/lib/orgNotifications";
import CommandPalette from "@/components/CommandPalette";
import EmptyState from "@/components/EmptyState";
import { searchOrgData } from "@/lib/orgSearch";
import { getMyEmployeeRecord } from "@/lib/employeeHub";
import { createClient } from "@/lib/supabase";
import { getOrgSettings, getOrgLogoUrl } from "@/lib/orgSettings";
import { getMyOrganizations, type MyOrgMembership } from "@/lib/runtime/getMyOrganizations";
import AskOrgBrain from "@/components/AskOrgBrain";
import { applyThemeColors, applyBuiltinTheme } from "@/lib/themeColors";
import { getOrgCustomTheme } from "@/lib/orgCustomTheme";
import { getThemePresets } from "@/lib/themePresets";
import { useSessionExpiryGuard } from "@/lib/useSessionExpiryGuard";
import MobileViewOnlyBanner from "@/components/MobileViewOnlyBanner";
import InstallAppButton from "@/components/InstallAppButton";
import QuickNotesWidget from "@/components/QuickNotesWidget";
import TrialCountdownBanner from "@/components/TrialCountdownBanner";
import PackageSelectionGate from "@/components/PackageSelectionGate";
import { getTrialInfo } from "@/lib/trial";
import { canManageTeam, canManageOrgSettings } from "@/lib/permissions";
import { countUnreadForOrg } from "@/lib/mail";
import { useOrgErrorCapture } from "@/lib/useOrgErrorCapture";
import { ENGINE_ICONS, NAV_LABELS, SEGMENT_TO_ENGINE, SEGMENT_ICONS, PLATFORM_SEGMENTS } from "@/lib/engineMeta";

const MOBILE_BREAKPOINT = 900;

const STATUS_COLORS: Record<string, string> = {
  operational: "#3ecf8e",
  warning: "#f5a623",
  critical: "#ef4444",
};

function getDefaultTitle(pathname: string, engines: InstalledEngine[]): string {
  const segments = pathname.split("/").filter(Boolean);
  const slug = segments[2];
  if (!slug) return "Overview";
  if (NAV_LABELS[slug]) return NAV_LABELS[slug];
  const engine = engines.find((e) => e.engines?.slug === slug);
  return engine?.engines?.name ?? "AUREVYN";
}

export default function OrgLayout({ children }: { children: ReactNode }) {
  const { orgId } = useParams<{ orgId: string }>();
  const pathname = usePathname();
  useSessionExpiryGuard();
  const [showBrain, setShowBrain] = useState(false);
  const [notifications, setNotifications] = useState<OrgNotification[]>([]);
  const [showNotifications, setShowNotifications] = useState(false);
  const [organization, setOrganization] = useState<Organization | null>(null);
  const [engines, setEngines] = useState<InstalledEngine[]>([]);
  const [membership, setMembership] = useState<MyMembership | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [trialExpired, setTrialExpired] = useState(false);
  useOrgErrorCapture(orgId);

  useEffect(() => {
    let active = true;

    async function load() {
      const [runtime, myMembership] = await Promise.all([
        getOrgRuntime(orgId),
        getMyMembership(orgId),
      ]);
      if (!active) return;

      if (!runtime) {
        setNotFound(true);
        setLoading(false);
        return;
      }

      setOrganization(runtime.organization);
      setEngines(runtime.engines);
      setMembership(myMembership);
      // Trial/plan gate: the founder is never gated
      if (!myMembership?.isFounder) {
        const trial = await getTrialInfo(orgId);
        if (active) setTrialExpired(trial.expired);
      }
      setLoading(false);

      const settings = await getOrgSettings(orgId);
      if (active) {
        setLogoUrl(getOrgLogoUrl(settings.logo_path));

        if (settings.theme === "custom") {
          const custom = await getOrgCustomTheme(orgId);
          if (custom && active) applyThemeColors(custom, orgId);
        } else if (settings.theme_preset_id) {
          const presets = await getThemePresets();
          const preset = presets.find(p => p.id === settings.theme_preset_id);
          if (preset && active) applyThemeColors(preset, orgId);
          else if (active) applyBuiltinTheme("rift-valley", orgId);
        } else {
          applyBuiltinTheme(settings.theme, orgId);
        }
      }

      if (myMembership) {
        const canManageTeamAccess = canManageTeam(myMembership);
        const hasInventory = runtime.engines.some((e) => e.engines?.slug === "inventory");
        const hasHR = runtime.engines.some((e) => e.engines?.slug === "hr-payroll");

        const myEmployeeRecord = myMembership.userId
          ? await getMyEmployeeRecord(orgId, myMembership.userId)
          : null;

        const notifs = await getOrgNotifications({
          orgId,
          hasInventory,
          hasHR,
          canManageTeam: canManageTeamAccess,
          canApprove: canManageTeamAccess,
          employeeId: myEmployeeRecord?.id ?? null,
          department: myEmployeeRecord?.department ?? null,
        });
        setNotifications(notifs);
      }
    }

    load();
    return () => { active = false; };
  }, [orgId]);

  if (loading) {
    return (
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: "100vh", background: "var(--bg-base)" }}>
        <EmptyState icon="⏳" message="Loading your organization..." />
      </div>
    );
  }

  if (notFound || !organization || !membership) {
    return (
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: "100vh", background: "var(--bg-base)" }}>
        <EmptyState
          icon={!membership ? "🔒" : "🏢"}
          message={!membership ? "You don't have access to this organization." : "Organization not found."}
          actionLabel="Back to dashboard"
          onAction={() => { window.location.href = "/dashboard"; }}
        />
      </div>
    );
  }

  const visibleEngines =
    membership.allowedEngines === null
      ? engines
      : engines.filter((e) => membership.allowedEngines!.includes(e.engines?.slug ?? ""));

const canManageTeamAccess = canManageTeam(membership);
const canManageOrgSettingsAccess = canManageOrgSettings(membership);
  const segments = pathname.split("/").filter(Boolean);
  const engineSlug = segments[2];

  // Every route belongs to exactly one engine and is unlocked by a license
  // for it. Only org identity and self-service pages (PLATFORM_SEGMENTS) sit
  // outside — those aren't features someone buys.
  const requiredEngine =
    !engineSlug || PLATFORM_SEGMENTS.has(engineSlug) ? null : (SEGMENT_TO_ENGINE[engineSlug] ?? engineSlug);
  const isGatedRoute = requiredEngine !== null;
  const hasEngine = requiredEngine ? visibleEngines.some((e) => e.engines?.slug === requiredEngine) : true;
  const orgHasEngine = requiredEngine ? engines.some((e) => e.engines?.slug === requiredEngine) : true;

  if ((engineSlug === "team" || engineSlug === "users" || engineSlug === "billing") && !canManageTeamAccess) {
    return (
      <EngineProvider organization={organization} installedEngines={visibleEngines} membership={membership}>
        <PageHeaderProvider>
          <OrgShell
            orgId={orgId}
            organization={organization}
            engines={visibleEngines}
            membership={membership}
            pathname={pathname}
            notifications={notifications}
            showNotifications={showNotifications}
            setShowNotifications={setShowNotifications}
            showBrain={showBrain}
            setShowBrain={setShowBrain}
            logoUrl={logoUrl}
          >
            <EmptyState icon="🚫" message="Only owners and admins can manage users and billing." />
          </OrgShell>
        </PageHeaderProvider>
      </EngineProvider>
    );
  }

   if (engineSlug === "settings" && !canManageOrgSettingsAccess) {
  return (
    <EngineProvider organization={organization} installedEngines={visibleEngines} membership={membership}>
      <PageHeaderProvider>
        <OrgShell
          orgId={orgId}
          organization={organization}
          engines={visibleEngines}
          membership={membership}
          pathname={pathname}
          notifications={notifications}
          showNotifications={showNotifications}
          setShowNotifications={setShowNotifications}
          showBrain={showBrain}
          setShowBrain={setShowBrain}
          logoUrl={logoUrl}
        >
          <EmptyState icon="🚫" message="Only owners and admins can manage organization settings." />
        </OrgShell>
      </PageHeaderProvider>
    </EngineProvider>
  );
}

  if (isGatedRoute && !hasEngine) {
    return (
      <EngineProvider organization={organization} installedEngines={visibleEngines} membership={membership}>
        <PageHeaderProvider>
          <OrgShell
            orgId={orgId}
            organization={organization}
            engines={visibleEngines}
            membership={membership}
            pathname={pathname}
            notifications={notifications}
            showNotifications={showNotifications}
            setShowNotifications={setShowNotifications}
            showBrain={showBrain}
            setShowBrain={setShowBrain}
            logoUrl={logoUrl}
          >
            <EmptyState
              icon="🔒"
              message={
                orgHasEngine
                  ? "You don't have a license for this engine yet. Ask an admin to assign you a seat."
                  : "This engine isn't active for your organization."
              }
              actionLabel="Open Engines"
              onAction={() => { window.location.href = `/org/${orgId}/engines`; }}
            />
          </OrgShell>
        </PageHeaderProvider>
      </EngineProvider>
    );
  }

  const installedSlugs = visibleEngines.map((e) => e.engines?.slug ?? "");

  const orgCommands = [
    { id: "overview", label: "Overview", icon: "🏠", path: `/org/${orgId}` },
    { id: "engines", label: "Engines", icon: "🧩", path: `/org/${orgId}/engines` },
    ...visibleEngines.map((e) => ({
      id: e.id,
      label: e.engines?.name ?? e.engines?.slug ?? "",
      icon: ENGINE_ICONS[e.engines?.slug ?? ""] ?? "⚙️",
      path: `/org/${orgId}/${e.engines?.slug}`,
    })),
    ...Object.entries(SEGMENT_TO_ENGINE)
      .filter(([, slug]) => installedSlugs.includes(slug))
      .map(([seg]) => ({
        id: seg,
        label: NAV_LABELS[seg] ?? seg,
        icon: SEGMENT_ICONS[seg] ?? "•",
        path: `/org/${orgId}/${seg}`,
      })),
    { id: "me", label: "Self Service", icon: "👤", path: `/org/${orgId}/me` },
    { id: "mail", label: "Mail", icon: "📬", path: `/org/${orgId}/mail` },
    ...(canManageTeamAccess ? [{ id: "users", label: "Users", icon: "🧑‍🤝‍🧑", path: `/org/${orgId}/users` }, { id: "billing", label: "Billing", icon: "🧾", path: `/org/${orgId}/billing` }] : []),
  ];

  return (
    <EngineProvider organization={organization} installedEngines={visibleEngines} membership={membership}>
      <PageHeaderProvider>
        <OrgShell
          orgId={orgId}
          organization={organization}
          engines={visibleEngines}
          membership={membership}
          pathname={pathname}
          notifications={notifications}
          showNotifications={showNotifications}
          setShowNotifications={setShowNotifications}
          showBrain={showBrain}
          setShowBrain={setShowBrain}
          logoUrl={logoUrl}
        >
          {children}
        </OrgShell>
        <CommandPalette
          items={orgCommands}
          onSearchData={(q) => searchOrgData(orgId, q, installedSlugs, membership.userId)}
          open={paletteOpen}
          onOpenChange={setPaletteOpen}
        />
        <MobileViewOnlyBanner />
        <QuickNotesWidget orgId={orgId} />
        <TrialCountdownBanner orgId={orgId} />
        {trialExpired && (
          canManageTeam(membership) ? (
            <div style={{ position: "fixed", inset: 0, zIndex: 10000, background: "var(--bg-base)", overflowY: "auto" }}>
              <PackageSelectionGate orgId={orgId} orgName={organization.name} onConfirmed={() => setTrialExpired(false)} />
            </div>
          ) : (
            <div style={{ position: "fixed", inset: 0, zIndex: 10000, background: "var(--bg-base)", display: "flex", alignItems: "center", justifyContent: "center", padding: 24, textAlign: "center", color: "var(--text-primary)" }}>
              <div>
                <h2 style={{ marginBottom: 8 }}>Trial ended</h2>
                <p style={{ color: "var(--text-secondary)", maxWidth: 380 }}>Your organization&apos;s free trial has ended. Ask an owner or admin to choose a plan to keep using AUREVYN.</p>
              </div>
            </div>
          )
        )}
      </PageHeaderProvider>
    </EngineProvider>
  );
}

function OrgShell({
  orgId,
  organization,
  engines,
  membership,
  pathname,
  notifications,
  showNotifications,
  setShowNotifications,
  showBrain,
  setShowBrain,
  logoUrl,
  children,
}: {
  orgId: string;
  organization: Organization;
  engines: InstalledEngine[];
  membership: MyMembership;
  pathname: string;
  notifications: OrgNotification[];
  showNotifications: boolean;
  setShowNotifications: (v: boolean) => void;
  showBrain: boolean;
  setShowBrain: (v: boolean) => void;
  logoUrl: string | null;
  children: ReactNode;
}) {
  const router = useRouter();
const canManageTeamAccess = canManageTeam(membership);
const canManageOrgSettingsAccess = canManageOrgSettings(membership);
const { header } = usePageHeader();  
  const [unreadMail, setUnreadMail] = useState(0);

  useEffect(() => {
    let active = true;
    const refresh = () => countUnreadForOrg(orgId).then((n) => { if (active) setUnreadMail(n); }).catch(() => {});
    refresh();
    const t = setInterval(() => { if (document.visibilityState === "visible") refresh(); }, 30000);
    return () => { active = false; clearInterval(t); };
  }, [orgId, pathname]);

  const [collapsed, setCollapsed] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const notifRef = useRef<HTMLDivElement>(null);
  const switcherRef = useRef<HTMLDivElement>(null);
  const [showSwitcher, setShowSwitcher] = useState(false);
  const [myOrgs, setMyOrgs] = useState<MyOrgMembership[] | null>(null);

  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < MOBILE_BREAKPOINT);
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);

  useEffect(() => {
    setMobileOpen(false);
    setShowNotifications(false);
    setShowSwitcher(false);
  }, [pathname, setShowNotifications]);

  useEffect(() => {
    if (showSwitcher && myOrgs === null) {
      getMyOrganizations().then(setMyOrgs);
    }
  }, [showSwitcher, myOrgs]);

  useEffect(() => {
    if (!showSwitcher) return;
    function handleClick(e: MouseEvent) {
      if (switcherRef.current && !switcherRef.current.contains(e.target as Node)) {
        setShowSwitcher(false);
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [showSwitcher]);

  useEffect(() => {
    if (!showNotifications) return;
    function handleClick(e: MouseEvent) {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setShowNotifications(false);
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [showNotifications, setShowNotifications]);

  async function handleLogout() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/login");
  }

  function openSearch() {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true }));
  }

  const sidebarWidth = isMobile ? 240 : collapsed ? 64 : 220;
  const showLabels = !collapsed || isMobile;

  const pageTitle = header?.title ?? getDefaultTitle(pathname, engines);
  const initial = (membership.userEmail ?? "?").charAt(0).toUpperCase();

  return (
    <div style={{ display: "flex", height: "100vh", overflow: "hidden", background: "var(--bg-base)" }}>
      {isMobile && mobileOpen && (
        <div
          onClick={() => setMobileOpen(false)}
          style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", zIndex: 150 }}
        />
      )}

      <aside
        style={{
          width: sidebarWidth,
          borderRight: "1px solid var(--border)",
          padding: "20px 12px",
          flexShrink: 0,
          overflowY: "auto",
          display: "flex",
          flexDirection: "column",
          transition: "width 0.15s ease, transform 0.2s ease",
          ...(isMobile
            ? {
                position: "fixed",
                top: 0,
                left: 0,
                height: "100vh",
                zIndex: 200,
                background: "var(--bg-base)",
                transform: mobileOpen ? "translateX(0)" : "translateX(-100%)",
              }
            : {}),
        }}
      >
        <div style={{ padding: "0 8px 12px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div
              ref={switcherRef}
              style={{ position: "relative", flex: 1, minWidth: 0 }}
            >
              <button
                onClick={() => setShowSwitcher(!showSwitcher)}
                title={organization.name}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  background: "transparent",
                  border: "none",
                  cursor: "pointer",
                  padding: 0,
                  width: "100%",
                  textAlign: "left",
                }}
              >
                {logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={logoUrl}
                    alt={organization.name}
                    style={{ width: 24, height: 24, borderRadius: 6, objectFit: "cover", flexShrink: 0 }}
                  />
                ) : (
                  <div
                    style={{
                      width: 24,
                      height: 24,
                      borderRadius: 6,
                      background: "var(--gold)",
                      color: "var(--gold-contrast)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: 12,
                      fontWeight: 800,
                      flexShrink: 0,
                    }}
                  >
                    {organization.name.charAt(0).toUpperCase()}
                  </div>
                )}

                {showLabels && (
                  <>
                    <span
                      style={{
                        color: "var(--gold)",
                        fontWeight: 800,
                        fontSize: 15,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        flex: 1,
                        minWidth: 0,
                      }}
                    >
                      {organization.name}
                    </span>
                    <span
                      title={`Status: ${organization.status}`}
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: "50%",
                        background: STATUS_COLORS[organization.status] ?? "var(--text-muted)",
                        flexShrink: 0,
                      }}
                    />
                    <span style={{ color: "var(--text-muted)", fontSize: 10, flexShrink: 0 }}>▾</span>
                  </>
                )}
              </button>

              {showSwitcher && (
                <div
                  style={{
                    position: "absolute",
                    top: "calc(100% + 6px)",
                    left: 0,
                    width: 220,
                    maxHeight: 300,
                    overflowY: "auto",
                    background: "var(--bg-card)",
                    border: "1px solid var(--border)",
                    borderRadius: 12,
                    boxShadow: "0 20px 60px rgba(0,0,0,0.5)",
                    zIndex: 300,
                  }}
                >
                  <div style={{ padding: "10px 12px", borderBottom: "1px solid var(--border)", fontSize: 11, fontWeight: 700, color: "var(--text-muted)" }}>
                    Switch organization
                  </div>

                  {myOrgs === null && (
                    <div style={{ padding: "14px 12px", fontSize: 12, color: "var(--text-muted)" }}>Loading...</div>
                  )}

                  {myOrgs?.length === 0 && (
                    <div style={{ padding: "14px 12px", fontSize: 12, color: "var(--text-muted)" }}>No other organizations.</div>
                  )}

                  {myOrgs?.map((m) => (
                    <Link
                      key={m.organization.id}
                      href={`/org/${m.organization.id}`}
                      onClick={() => setShowSwitcher(false)}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        padding: "10px 12px",
                        fontSize: 12,
                        textDecoration: "none",
                        color: m.organization.id === orgId ? "var(--gold)" : "var(--text-primary)",
                        fontWeight: m.organization.id === orgId ? 700 : 500,
                        background: m.organization.id === orgId ? "var(--bg-elevated)" : "transparent",
                      }}
                    >
                      <span
                        style={{
                          width: 6,
                          height: 6,
                          borderRadius: "50%",
                          background: STATUS_COLORS[m.organization.status] ?? "var(--text-muted)",
                          flexShrink: 0,
                        }}
                      />
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {m.organization.name}
                      </span>
                    </Link>
                  ))}

                  {membership?.isFounder && (
                  <Link
                    href="/dashboard"
                    onClick={() => setShowSwitcher(false)}
                    style={{
                      display: "block",
                      padding: "10px 12px",
                      fontSize: 12,
                      textDecoration: "none",
                      color: "var(--text-muted)",
                      borderTop: "1px solid var(--border)",
                    }}
                  >
                    ← Founder dashboard
                  </Link>
                  )}
                </div>
              )}
            </div>

            {!isMobile && (
              <button
                onClick={() => setCollapsed(!collapsed)}
                title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                style={{
                  background: "transparent",
                  border: "1px solid var(--border)",
                  borderRadius: 8,
                  width: 24,
                  height: 24,
                  flexShrink: 0,
                  marginLeft: 6,
                  cursor: "pointer",
                  color: "var(--text-muted)",
                  fontSize: 11,
                }}
              >
                {collapsed ? "»" : "«"}
              </button>
            )}
          </div>
        </div>

        <div style={{ flex: 1 }}>
          <SidebarLink
            href={`/org/${orgId}`}
            label="Overview"
            icon="🏠"
            active={pathname === `/org/${orgId}`}
            showLabel={showLabels}
          />
          <SidebarLink
            href={`/org/${orgId}/engines`}
            label="Engines"
            icon="🧩"
            active={pathname.startsWith(`/org/${orgId}/engines`)}
            showLabel={showLabels}
          />

          <div style={{ height: 1, background: "var(--border)", margin: "12px 4px" }} />

          {engines.map((installed) => {
            const slug = installed.engines?.slug ?? "";
            const children = Object.entries(SEGMENT_TO_ENGINE)
              .filter(([, engineSlug]) => engineSlug === slug)
              .map(([seg]) => seg);
            return (
              <div key={installed.id}>
                <SidebarLink
                  href={`/org/${orgId}/${slug}`}
                  label={installed.engines?.name ?? slug}
                  icon={ENGINE_ICONS[slug] ?? "⚙️"}
                  active={pathname.startsWith(`/org/${orgId}/${slug}`)}
                  showLabel={showLabels}
                />
                {showLabels &&
                  children.map((seg) => (
                    <SidebarLink
                      key={seg}
                      indent
                      href={`/org/${orgId}/${seg}`}
                      label={NAV_LABELS[seg] ?? seg}
                      icon={SEGMENT_ICONS[seg] ?? "•"}
                      active={pathname.startsWith(`/org/${orgId}/${seg}`)}
                      showLabel={showLabels}
                    />
                  ))}
              </div>
            );
          })}

          <div style={{ height: 1, background: "var(--border)", margin: "12px 4px" }} />

          {showLabels && (
            <div style={{ fontSize: 10, textTransform: "uppercase", letterSpacing: "0.08em", color: "var(--text-muted)", padding: "0 12px 6px" }}>
              General
            </div>
          )}
          <SidebarLink
            href={`/org/${orgId}/me`}
            label="Self Service"
            icon="👤"
            active={pathname.startsWith(`/org/${orgId}/me`)}
            showLabel={showLabels}
          />
          <SidebarLink
            href={`/org/${orgId}/mail`}
            label="Mail"
            icon="📬"
            active={pathname.startsWith(`/org/${orgId}/mail`)}
            showLabel={showLabels}
            badge={unreadMail}
          />
          {canManageTeamAccess && (
            <SidebarLink
              href={`/org/${orgId}/users`}
              label="Users"
              icon="🧑‍🤝‍🧑"
              active={pathname.startsWith(`/org/${orgId}/users`)}
              showLabel={showLabels}
            />
          )}
          {canManageTeamAccess && (
            <SidebarLink
              href={`/org/${orgId}/billing`}
              label="Billing"
              icon="🧾"
              active={pathname.startsWith(`/org/${orgId}/billing`)}
              showLabel={showLabels}
            />
          )}
          {canManageOrgSettingsAccess && (
            <SidebarLink
              href={`/org/${orgId}/settings`}
              label="Settings"
              icon="⚙️"
              active={pathname.startsWith(`/org/${orgId}/settings`)}
              showLabel={showLabels}
            />
          )}
        </div>

        <div style={{ borderTop: "1px solid var(--border)", paddingTop: 12, marginTop: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 8px" }}>
            <div
              title={membership.userEmail ?? undefined}
              style={{
                width: 28,
                height: 28,
                borderRadius: "50%",
                background: "var(--gold)",
                color: "var(--gold-contrast)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 12,
                fontWeight: 700,
                flexShrink: 0,
              }}
            >
              {initial}
            </div>
            {showLabels && (
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: "var(--text-primary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {membership.userEmail ?? "Unknown user"}
                </div>
                <div style={{ fontSize: 10, color: "var(--text-muted)", textTransform: "capitalize" }}>
                  {membership.role}
                </div>
              </div>
            )}
          </div>
          <InstallAppButton variant="sidebar" showLabel={showLabels} />
          <button
            onClick={handleLogout}
            title="Log out"
            style={{
              width: "100%",
              marginTop: 6,
              padding: "8px 8px",
              background: "transparent",
              border: "1px solid var(--border)",
              borderRadius: 8,
              color: "var(--text-secondary)",
              fontSize: 12,
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: showLabels ? "flex-start" : "center",
              gap: 8,
            }}
          >
            <span>🚪</span>
            {showLabels && <span>Log out</span>}
          </button>
        </div>
      </aside>

      <main style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden", position: "relative" }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "12px 20px 0",
            flexShrink: 0,
            gap: 12,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
            {isMobile && (
              <button
                onClick={() => setMobileOpen(true)}
                style={{
                  background: "var(--bg-card)",
                  border: "1px solid var(--border)",
                  borderRadius: 10,
                  width: 36,
                  height: 36,
                  cursor: "pointer",
                  fontSize: 16,
                  flexShrink: 0,
                }}
              >
                ☰
              </button>
            )}
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 16, fontWeight: 700, color: "var(--text-primary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {pageTitle}
              </div>
              {header?.subtitle && (
                <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 2 }}>
                  {header.subtitle}
                </div>
              )}
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
            {header?.actions?.map((action, i) => (
              <button
                key={i}
                onClick={action.onClick}
                style={{
                  background: action.variant === "secondary" ? "transparent" : "var(--gold)",
                  color: action.variant === "secondary" ? "var(--text-primary)" : "var(--gold-contrast)",
                  border: action.variant === "secondary" ? "1px solid var(--border)" : "none",
                  borderRadius: 10,
                  padding: "0 14px",
                  height: 36,
                  cursor: "pointer",
                  fontSize: 12,
                  fontWeight: 700,
                }}
              >
                {action.label}
              </button>
            ))}

            <button
              onClick={openSearch}
              title="Search (Ctrl+K)"
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                background: "var(--bg-card)",
                border: "1px solid var(--border)",
                borderRadius: "10px",
                padding: "0 12px",
                height: "36px",
                cursor: "pointer",
                fontSize: "12px",
                color: "var(--text-muted)",
              }}
            >
              <span>🔍</span>
              <span style={{ display: isMobile ? "none" : "inline" }}>Search...</span>
              <span
                style={{
                  fontSize: 10,
                  border: "1px solid var(--border)",
                  borderRadius: 4,
                  padding: "1px 5px",
                  display: isMobile ? "none" : "inline",
                }}
              >
                Ctrl K
              </span>
            </button>

            <button
              onClick={() => setShowBrain(true)}
              style={{
                background: "var(--gold)",
                color: "var(--gold-contrast)",
                border: "none",
                borderRadius: "10px",
                padding: "0 14px",
                height: "36px",
                cursor: "pointer",
                fontSize: "12px",
                fontWeight: 700,
              }}
            >
              ✨ Ask AUREVYN
            </button>

            <div ref={notifRef} style={{ position: "relative" }}>
              <button
                onClick={() => setShowNotifications(!showNotifications)}
                style={{
                  background: "var(--bg-card)",
                  border: "1px solid var(--border)",
                  borderRadius: "10px",
                  width: "36px",
                  height: "36px",
                  cursor: "pointer",
                  fontSize: "16px",
                  position: "relative",
                }}
              >
                🔔
                {notifications.length > 0 && (
                  <span
                    style={{
                      position: "absolute",
                      top: "-4px",
                      right: "-4px",
                      background: "var(--gold)",
                      color: "var(--gold-contrast)",
                      borderRadius: "50%",
                      width: "16px",
                      height: "16px",
                      fontSize: "9px",
                      fontWeight: 700,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    {notifications.length}
                  </span>
                )}
              </button>

              {showNotifications && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  style={{
                    position: "absolute",
                    top: "44px",
                    right: 0,
                    width: "340px",
                    maxHeight: "420px",
                    overflowY: "auto",
                    background: "var(--bg-card)",
                    border: "1px solid var(--border)",
                    borderRadius: "14px",
                    boxShadow: "0 20px 60px rgba(0,0,0,0.5)",
                    zIndex: 100,
                  }}
                >
                  <div style={{ padding: "12px 16px", borderBottom: "1px solid var(--border)", fontWeight: 700, fontSize: "13px" }}>
                    Notifications
                  </div>

                  {notifications.length === 0 && (
                    <div style={{ padding: "20px", textAlign: "center", color: "var(--text-muted)", fontSize: "13px" }}>
                      Nothing right now.
                    </div>
                  )}

                  {notifications.map((n) => (
                    <Link
                      key={n.id}
                      href={n.href}
                      onClick={() => setShowNotifications(false)}
                      style={{
                        display: "flex",
                        gap: "10px",
                        padding: "12px 16px",
                        borderBottom: "1px solid var(--border)",
                        textDecoration: "none",
                        color: "var(--text-primary)",
                      }}
                    >
                      <span style={{ fontSize: "16px", flexShrink: 0 }}>{n.icon}</span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: "12px", fontWeight: 600 }}>{n.title}</div>
                        <div style={{ fontSize: "11px", color: "var(--text-muted)" }}>{n.detail}</div>
                        {n.time && <div style={{ fontSize: "10px", color: "var(--text-muted)", marginTop: "2px" }}>{n.time}</div>}
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        <div style={{ flex: 1, overflowY: "auto", overflowX: "hidden", padding: "0 20px 20px", display: "flex", flexDirection: "column", minHeight: 0 }}>
          {children}
        </div>
      </main>

      {showBrain && (
        <AskOrgBrain
          orgId={orgId}
          orgName={organization.name}
          installedSlugs={engines.map((e) => e.engines?.slug ?? "")}
          onClose={() => setShowBrain(false)}
        />
      )}
    </div>
  );
}

function SidebarLink({
  href,
  label,
  icon,
  active,
  showLabel,
  indent,
  badge,
}: {
  href: string;
  label: string;
  icon: string;
  active: boolean;
  showLabel: boolean;
  indent?: boolean;
  badge?: number;
}) {
  return (
    <Link
      href={href}
      title={showLabel ? undefined : label}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        padding: indent ? "7px 12px 7px 34px" : "10px 12px",
        borderRadius: 10,
        marginBottom: 4,
        textDecoration: "none",
        color: active ? "var(--gold-contrast)" : "var(--text-secondary)",
        background: active ? "var(--gold)" : "transparent",
        fontSize: indent ? 12 : 13,
        fontWeight: active ? 700 : 500,
        justifyContent: showLabel ? "flex-start" : "center",
      }}
    >
      <span>{icon}</span>
      {showLabel && <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1 }}>{label}</span>}
      {!!badge && badge > 0 && (
        <span
          aria-label={`${badge} unread`}
          style={{ minWidth: 18, height: 18, padding: "0 5px", borderRadius: 9, fontSize: 11, fontWeight: 800, display: "inline-flex", alignItems: "center", justifyContent: "center", background: active ? "var(--gold-contrast)" : "var(--gold)", color: active ? "var(--gold)" : "var(--gold-contrast)" }}
        >
          {badge > 99 ? "99+" : badge}
        </span>
      )}
    </Link>
  );
}
