import type { Meta, StoryObj } from "@storybook/react-vite";
import AdminPanel from "../AdminPanel";
import RosterBoard from "../RosterBoard";
import AuditLog from "../admin/AuditLog";
import BadgeManager from "../admin/BadgeManager";
import SafeZonesManager from "../admin/SafeZonesManager";
import StaffManager from "../admin/StaffManager";
import { fetchSharedSession, getStaffSessionSnapshot, isStaffSessionLoading, restoreStaffSessionSnapshot } from "../../lib/session";
import { managementFixtureFetch, managementReports, type ManagementState } from "./fixtures/management";

function ManagementExperience({ lang = "ar", state = "login" }: { lang?: "ar" | "fr"; state?: ManagementState }) {
  return <main className="min-h-screen bg-page p-6 text-text" dir={lang === "ar" ? "rtl" : "ltr"} lang={lang}>
    <h1 className="sr-only">{lang === "ar" ? "المرصد" : "Observatoire"}</h1>
    <h2 className="sr-only">{lang === "ar" ? "المرصد" : "Observatoire"}</h2>
    {state.startsWith("roster") ? <div className="mx-auto w-full max-w-5xl"><RosterBoard lang={lang} /></div>
      : state === "staff" ? <StaffManager lang={lang} />
      : state === "badges" ? <BadgeManager lang={lang} onAuthError={() => false} />
      : state === "zones" ? <SafeZonesManager lang={lang} onAuthError={() => false} />
      : state === "audit" ? <AuditLog lang={lang} onAuthError={() => false} />
      : <AdminPanel lang={lang} reports={managementReports} onRefresh={() => {}} />}
  </main>;
}
const meta = {
  title: "Observatory/Management", component: ManagementExperience,
  args: { lang: "ar", state: "login" },
  beforeEach: async ({ args }) => {
    const original = window.fetch;
    const previousSession = getStaffSessionSnapshot();
    const previousLoading = isStaffSessionLoading();
    window.fetch = (input, init) => managementFixtureFetch(input, args.state ?? "login", init);
    await fetchSharedSession(true);
    return () => {
      window.fetch = original;
      restoreStaffSessionSnapshot(previousSession, previousLoading);
    };
  },
} satisfies Meta<typeof ManagementExperience>;
export default meta;
type Story = StoryObj<typeof meta>;
export const ArabicLogin: Story = { globals: { direction: "rtl" } };
export const FrenchLogin: Story = { args: { lang: "fr" }, globals: { direction: "ltr" } };
export const ArabicAdmin: Story = { args: { state: "admin" }, globals: { direction: "rtl" } };
export const FrenchAdmin: Story = { args: { lang: "fr", state: "admin" }, globals: { direction: "ltr" } };
export const ArabicRosterLocked: Story = { args: { state: "roster-locked" }, globals: { direction: "rtl" } };
export const FrenchRosterLocked: Story = { args: { lang: "fr", state: "roster-locked" }, globals: { direction: "ltr" } };
export const ArabicRoster: Story = { args: { state: "roster" }, globals: { direction: "rtl" } };
export const FrenchRoster: Story = { args: { lang: "fr", state: "roster" }, globals: { direction: "ltr" } };
export const ArabicRosterReader: Story = { args: { state: "roster-reader" }, globals: { direction: "rtl" } };
export const FrenchRosterReader: Story = { args: { lang: "fr", state: "roster-reader" }, globals: { direction: "ltr" } };
export const ArabicStaff: Story = { args: { state: "staff" }, globals: { direction: "rtl" } };
export const FrenchStaff: Story = { args: { lang: "fr", state: "staff" }, globals: { direction: "ltr" } };
export const ArabicBadges: Story = { args: { state: "badges" }, globals: { direction: "rtl" } };
export const FrenchBadges: Story = { args: { lang: "fr", state: "badges" }, globals: { direction: "ltr" } };
export const ArabicZones: Story = { args: { state: "zones" }, globals: { direction: "rtl" } };
export const FrenchZones: Story = { args: { lang: "fr", state: "zones" }, globals: { direction: "ltr" } };
export const ArabicAudit: Story = { args: { state: "audit" }, globals: { direction: "rtl" } };
export const FrenchAudit: Story = { args: { lang: "fr", state: "audit" }, globals: { direction: "ltr" } };
