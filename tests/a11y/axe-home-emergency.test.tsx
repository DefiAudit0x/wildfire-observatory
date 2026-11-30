import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import axe from "axe-core";
import HomeHub from "../../src/components/HomeHub";
import EmergencyContactsCard from "../../src/components/layout/EmergencyContactsCard";
import TrappedSOSModal from "../../src/components/TrappedSOSModal";

const location = { lat: 36.75, lng: 3.06 };
const threat = { kind: "report" as const, confirmed: true, distanceM: 500 };
afterEach(() => { cleanup(); vi.unstubAllGlobals(); document.documentElement.lang = "en"; document.documentElement.removeAttribute("dir"); });
const audit = async () => {
  const result = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } });
  expect(result.violations.map(({ id, nodes }) => ({ id, targets: nodes.map(node => node.target) }))).toEqual([]);
};
describe.each(["ar", "fr"] as const)("home and emergency accessibility (%s)", lang => {
  it("audits home and country contacts", async () => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    render(<main lang={lang} dir={document.documentElement.dir}><h1>Observatory</h1><HomeHub lang={lang} reportsCount={0} sosCount={0} syncState="live" onNavigate={() => {}} onTriggerSOS={() => {}} /><EmergencyContactsCard isArabic={lang === "ar"} /></main>);
    await audit();
  });
  it.each(["verified", "no_location", "no_fires"])("audits %s dialog and recording controls, suppresses Escape and restores focus", async state => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({}), { status: 200 })));
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    function Flow() {
      const [open, setOpen] = useState(false);
      return <main lang={lang} dir={lang === "ar" ? "rtl" : "ltr"}><h1>Observatory</h1><button onClick={() => setOpen(true)}>SOS</button>{open && <TrappedSOSModal lang={lang} onClose={() => setOpen(false)} userLocation={state === "no_location" ? null : location} nearestThreat={state === "no_fires" ? null : threat} />}</main>;
    }
    render(<Flow />);
    const trigger = screen.getByRole("button", { name: "SOS" });
    trigger.focus(); fireEvent.click(trigger);
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    await audit();
    const start = state === "verified" ? (lang === "ar" ? "اضغط لبدء تسجيل الاستغاثة الصوتية" : "Commencer l'enregistrement vocal") : state === "no_location" ? (lang === "ar" ? "إرسال استغاثة بدون موقع GPS" : "Envoyer un SOS sans position GPS") : (lang === "ar" ? "أنا في خطر — متابعة الاستغاثة" : "Je suis en danger — Continuer");
    fireEvent.click(screen.getByText(start));
    await screen.findByText("00:00");
    await audit();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: lang === "ar" ? "إغلاق" : "Fermer" })[0]);
    await waitFor(() => expect(trigger).toHaveFocus());
  });
});
