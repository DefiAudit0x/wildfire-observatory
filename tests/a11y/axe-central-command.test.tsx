import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import axe from "axe-core";
import CentralCommand from "../../src/components/CentralCommand";
import { commandFixtureFetch, commandReports, commandSos } from "../../src/components/ui/fixtures/command";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.documentElement.lang = "en";
  document.documentElement.removeAttribute("dir");
});

const audit = async () => {
  // jsdom cannot compute contrast. Browser scans retain every axe rule.
  const result = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } });
  expect(result.violations.map(({ id, nodes }) => ({ id, targets: nodes.map(({ target }) => target) }))).toEqual([]);
};

describe.each([
  { dir: "rtl", lang: "ar" },
  { dir: "ltr", lang: "fr" },
] as const)("central command accessibility ($dir)", ({ dir, lang }) => {
  it.each([false, true])("audits unlocked=%s and the resolve confirmation", async (unlocked) => {
    document.documentElement.dir = dir;
    document.documentElement.lang = lang;
    // Leaflet's preferCanvas renderer requires drawing methods that jsdom
    // does not implement. Keep the real map/markers/controls in the DOM;
    // stub only the drawing context, which has no accessibility nodes.
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      translate() {}, scale() {}, save() {}, restore() {}, beginPath() {},
      moveTo() {}, lineTo() {}, closePath() {}, stroke() {}, fill() {},
      clearRect() {}, rect() {}, arc() {}, setLineDash() {}, setTransform() {}, clip() {},
    } as unknown as CanvasRenderingContext2D);
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
    vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL, init?: RequestInit) => commandFixtureFetch(input, unlocked, init)));
    const { container } = render(<main dir={dir} lang={lang}>
      <h1>{lang === "ar" ? "المرصد" : "Observatoire"}</h1>
      <CentralCommand lang={lang} reports={commandReports} satellites={[]} sosCalls={commandSos} userLocation={null} />
    </main>);
    if (!unlocked) {
      expect(await screen.findByLabelText(lang === "ar" ? "كلمة السر" : "Mot de passe")).toBeVisible();
      expect(screen.queryByText("SUPER ADMIN")).not.toBeInTheDocument();
      await audit();
      return;
    }
    expect(await screen.findByText("SUPER ADMIN")).toBeVisible();
    await waitFor(() => expect(container.querySelector(".leaflet-container")).toBeTruthy());
    expect(await screen.findByText(lang === "ar" ? "وحدة بجاية" : "Unité Béjaïa")).toBeVisible();
    await audit();
    const resolve = screen.getByRole("button", { name: lang === "ar" ? "تم الإنقاذ" : "Sauvé" });
    resolve.focus();
    fireEvent.click(resolve);
    const dialog = await screen.findByRole("dialog", { name: lang === "ar" ? "تأكيد الإثبات" : "Confirmer le sauvetage" });
    expect(within(dialog).getByRole("button", { name: lang === "ar" ? "تم الإنقاذ" : "Secouru" })).toBeVisible();
    await audit();
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(resolve).toHaveFocus());
  }, 20000);
});
