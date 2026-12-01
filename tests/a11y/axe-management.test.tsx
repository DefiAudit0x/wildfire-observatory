import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import axe from "axe-core";
import AdminPanel from "../../src/components/AdminPanel";
import RosterBoard from "../../src/components/RosterBoard";
import AuditLog from "../../src/components/admin/AuditLog";
import BadgeManager from "../../src/components/admin/BadgeManager";
import SafeZonesManager from "../../src/components/admin/SafeZonesManager";
import StaffManager from "../../src/components/admin/StaffManager";
import { fetchSharedSession } from "../../src/lib/session";
import { managementFixtureFetch, managementReports, type ManagementState } from "../../src/components/ui/fixtures/management";

vi.mock("../../src/utils/live", () => ({ useLiveEvents: vi.fn() }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); document.documentElement.lang = "en"; document.documentElement.removeAttribute("dir"); });
async function audit() {
  // jsdom has no computed color contrast; the browser check retains that rule.
  const result = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } });
  expect(result.violations.map(({ id, nodes }) => ({ id, targets: nodes.map(({ target }) => target) }))).toEqual([]);
}
const states: ManagementState[] = ["login", "admin", "roster-locked", "roster", "roster-reader", "staff", "badges", "zones", "audit"];
describe.each([{ lang: "ar", dir: "rtl" }, { lang: "fr", dir: "ltr" }] as const)("management accessibility $dir", ({ lang, dir }) => {
  it.each(states)("audits %s", async state => {
    document.documentElement.lang = lang; document.documentElement.dir = dir;
    vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL, init?: RequestInit) => managementFixtureFetch(input, state, init)));
    await fetchSharedSession(true);
    render(<main dir={dir} lang={lang}><h1>{lang === "ar" ? "المرصد" : "Observatoire"}</h1><h2 className="sr-only">{lang === "ar" ? "المرصد" : "Observatoire"}</h2>
      {state.startsWith("roster") ? <RosterBoard lang={lang} />
        : state === "staff" ? <StaffManager lang={lang} />
        : state === "badges" ? <BadgeManager lang={lang} onAuthError={() => false} />
        : state === "zones" ? <SafeZonesManager lang={lang} onAuthError={() => false} />
        : state === "audit" ? <AuditLog lang={lang} onAuthError={() => false} />
        : <AdminPanel lang={lang} reports={managementReports} onRefresh={() => {}} />}
    </main>);
    if (state === "admin") await screen.findByText(lang === "ar" ? "إجمالي البلاغات" : "Total signalements");
    if (state === "login") {
      await waitFor(() => expect(document.querySelectorAll('input[type="password"]')).toHaveLength(2));
      document.querySelectorAll<HTMLInputElement>('input[type="password"]').forEach(input => expect(input.value).toBe(""));
    }
    if (state === "roster" || state === "roster-reader") await screen.findByText("منصب");
    if (state === "staff") await screen.findByText("AG-16");
    if (state === "badges") await screen.findByText("VOL-001");
    if (state === "zones") await screen.findByText(lang === "ar" ? "مركز أ" : "Centre A");
    await audit();
    if (state === "admin" || state === "roster" || state === "zones") {
      const trigger = state === "admin" ? screen.getAllByTitle("Delete Report Permanently")[0]
        : screen.getAllByTitle(state === "roster" ? (lang === "ar" ? "إزالة المنصب" : "Retirer le poste") : (lang === "ar" ? "حذف المركز" : "Supprimer le centre"))[0];
      trigger.focus(); fireEvent.click(trigger);
      const dialog = await screen.findByRole("dialog");
      await audit();
      fireEvent.keyDown(dialog, { key: "Escape" });
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      await waitFor(() => expect(trigger).toHaveFocus());
    }
  }, 20000);
});
