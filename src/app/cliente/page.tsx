import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AgentDashboard } from "@/components/agent-dashboard";
import { AliadoDashboard, type AliadoPanelData } from "@/components/aliado-dashboard";
import { ClientDashboard } from "@/components/client-dashboard";
import { getCurrentAccount, getCurrentDashboardAccount, getCurrentLogin } from "@/lib/mysql-auth";
import { getPublishedPropertiesData } from "@/lib/property-data";
import { findDepartment } from "@/lib/regions";
import { getDirectListings } from "@/lib/rentals";
import { getTeamMemberByAccount } from "@/lib/team";
import { teamRoleLabels } from "@/lib/team-roles";
import { visitWhenLabel } from "@/lib/visit-slots";
import { getVisitSettingsFor, listBookingsFor } from "@/lib/visits";
import { boliviaToday } from "@/lib/aliado-report-input";
import { getPanelState, listMemberReports } from "@/lib/aliado-reports";
import { getAgency, getAgentLogin } from "@/lib/crm";
import { listCalendarHomes } from "@/lib/calendar";
import { hasDatabaseConfig } from "@/lib/mysql";
import { buildSeoMetadata } from "@/lib/seo";
import { getUrbanitoLink, urbanitoBotUsername, urbanitoEnabled } from "@/lib/urbanito";
import { aliadoListingStates, aliadoRequests } from "@/lib/database-publications";
import { getListingAudience } from "@/lib/property-audience";
import { ownerListingStatus, ownerListingStatusLabels } from "@/lib/listing-moderation";

export const dynamic = "force-dynamic";

export const metadata: Metadata = buildSeoMetadata({
  title: "Mi cuenta",
  description: "Tus anuncios de alquiler en Zentro Urbano: visitas, contactos, disponibilidad, solicitudes y tu perfil.",
  path: "/cliente",
  noIndex: true,
});

export default async function ClientPage() {
  const account = await getCurrentAccount();
  if (account?.kind === "aliado" && account.storage === "mysql") {
    return <AliadoDashboard data={await aliadoPanel(account.id, account.display_name, account.role_label)} />;
  }
  // An agent of an inmobiliaria: their clients only. A deactivated agent is signed out by the
  // agency, so a missing row here just sends them away.
  if (account?.kind === "agente" && account.storage === "mysql") {
    const agent = await getAgentLogin(account.id).catch(() => null);
    if (!agent) redirect("/propiedades");
    const homes = await listCalendarHomes(agent.agencyAccountId).catch(() => []);
    return <AgentDashboard agentName={agent.agentName} agencyName={agent.agencyName} color={agent.color} homes={homes.map((home) => ({ slug: home.slug, title: home.title }))} />;
  }
  if (account && account.kind !== "owner") {
    redirect("/propiedades");
  }

  const dashboard = await getCurrentDashboardAccount();

  if (!dashboard) {
    redirect("/login?next=/cliente");
  }

  // Visits booked on the owner's listings; null while the visit tables are missing.
  const slugs = (dashboard.properties ?? []).map((property) => property.slug);
  const [bookings, settings, login, urbanitoLink, agency] = await Promise.all([
    listBookingsFor(slugs).catch(() => null),
    getVisitSettingsFor(slugs).catch(() => null),
    getCurrentLogin(),
    urbanitoEnabled() ? getUrbanitoLink(dashboard.id).catch(() => null) : null,
    account?.storage === "mysql" ? getAgency(dashboard.id).catch(() => null) : null,
  ]);
  const visits = bookings && settings ? { bookings, settings } : null;

  return (
    <Suspense fallback={<DashboardFallback />}>
      <ClientDashboard
        account={dashboard}
        visits={visits}
        login={login && login.account_id === dashboard.id ? { hasPassword: Boolean(Number(login.has_password)) } : null}
        urbanito={urbanitoLink ? { ...urbanitoLink, botUsername: urbanitoBotUsername } : null}
        calendar={account?.storage === "mysql" && hasDatabaseConfig()}
        agency={agency}
      />
    </Suspense>
  );
}

// An aliado sees only the visits they host and the homes they work on.
async function aliadoPanel(accountId: string, name: string, roleLabel: string): Promise<AliadoPanelData> {
  const [team, login] = await Promise.all([getTeamMemberByAccount(accountId).catch(() => null), getCurrentLogin()]);
  const hasPassword = Boolean(login && login.account_id === accountId && Number(login.has_password));
  if (!team) return { name, roleLabel, hasPassword, member: null, homes: [], visits: [], reports: null, panel: null, loaded: null };
  const { member, assignments } = team;
  const properties = new Map(getDirectListings(await getPublishedPropertiesData()).map((property) => [property.slug, property]));
  // The log of this month and the previous one (the last 7 days can cross a month); null while
  // 012_aliado_reports is missing.
  const today = boliviaToday();
  const previousMonth = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 2, 1)).toISOString().slice(0, 10);
  const [bookings, reports, panel, loaded] = await Promise.all([
    listBookingsFor(assignments.map((assignment) => assignment.propertySlug)).catch(() => null),
    listMemberReports(member.id, previousMonth, today).catch(() => null),
    getPanelState(member.id).catch(() => null),
    aliadoRequests(member.id).catch(() => null),
  ]);
  // What the owner sees of each published home they loaded: people who opened it, asked for the
  // WhatsApp and booked a visit, and whether it is still shown.
  const loadedSlugs = (loaded ?? []).flatMap((request) => request.status === "approved" && request.propertySlug ? [request.propertySlug] : []);
  const [audience, states, loadedBookings] = await Promise.all([
    getListingAudience(loadedSlugs).catch(() => null),
    aliadoListingStates(loadedSlugs).catch(() => null),
    listBookingsFor(loadedSlugs).catch(() => null),
  ]);
  return {
    name,
    roleLabel,
    hasPassword,
    reports,
    panel,
    // The homes this aliado loaded for owners, with where each review stands.
    loaded: loaded === null ? null : loaded.map((request) => ({
      metrics: request.status === "approved" && request.propertySlug ? {
        audience: audience ? audience.get(request.propertySlug) ?? { views7: 0, views30: 0, viewsTotal: 0, contacts7: 0, contacts30: 0, contactsTotal: 0 } : null,
        visits: loadedBookings === null ? null : loadedBookings.filter((booking) => booking.propertySlug === request.propertySlug && booking.status !== "cancelled").length,
        state: states?.get(request.propertySlug) ? ownerListingStatusLabels[ownerListingStatus(states.get(request.propertySlug)!.accountStatus, states.get(request.propertySlug)!.published)] : null,
        live: states?.get(request.propertySlug)?.published ?? null,
      } : null,
      direct: Boolean(request.aliado?.direct),
      id: request.id,
      title: request.details?.title || "Vivienda",
      zone: request.details?.zone ?? "",
      ownerName: request.contactName,
      status: request.status,
      reason: request.reviewReason ?? null,
      slug: request.status === "approved" ? request.propertySlug ?? null : null,
      sentAt: new Date(request.createdAt).toLocaleDateString("es-BO", { timeZone: "America/La_Paz", day: "numeric", month: "short" }),
    })),
    member: {
      name: member.name,
      slug: member.slug,
      photoUrl: member.photoUrl,
      department: findDepartment(member.department)?.name ?? "",
      levelLabel: teamRoleLabels[member.level],
      bio: member.bio,
    },
    homes: assignments.flatMap((assignment) => {
      const home = properties.get(assignment.propertySlug);
      return home ? [{ slug: home.slug, title: home.title, zone: home.zone, roleLabel: teamRoleLabels[assignment.role], handlesVisits: assignment.handlesVisits }] : [];
    }),
    visits: bookings === null ? null : bookings
      .filter((booking) => booking.hostMemberId === member.id && !booking.past)
      .map((booking) => ({
        id: booking.id,
        when: visitWhenLabel(booking.startsAt),
        title: properties.get(booking.propertySlug)?.title ?? "Vivienda",
        slug: booking.propertySlug,
        visitorName: booking.visitorName,
        visitorWhatsapp: booking.visitorWhatsapp,
        note: booking.note,
        cancelled: booking.status === "cancelled",
      })),
  };
}

function DashboardFallback() {
  return (
    <main className="min-h-[70svh] bg-neutral-50 px-4 py-16">
      <div className="mx-auto max-w-7xl rounded-[28px] border border-black/10 bg-white p-6">
        <p className="text-sm font-semibold text-neutral-500">Cargando tu cuenta...</p>
      </div>
    </main>
  );
}
