import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import axe from "axe-core";
import AppFooter from "../../src/components/layout/AppFooter";
import HeaderBar from "../../src/components/layout/HeaderBar";
import LocationStatusBar from "../../src/components/layout/LocationStatusBar";
import ProximityAlertBar from "../../src/components/layout/ProximityAlertBar";
import SosFab from "../../src/components/layout/SosFab";
import TabBar from "../../src/components/layout/TabBar";
import { DATASET_KEYS, type DatasetHealth, type DatasetKey } from "../../src/utils/datasetHealth";
import { useState } from "react";
import type { TabId } from "../../src/types";
import type { ProximityAlert } from "../../src/hooks/useProximityAlerts";

const datasetHealth = Object.fromEntries(
  DATASET_KEYS.map((key) => [key, { lastSuccess: Date.now(), lastAttemptOk: true } satisfies DatasetHealth]),
) as Record<DatasetKey, DatasetHealth>;

const activeAlerts: ProximityAlert[] = [{
  id: "a11y-alert",
  lat: 36.75,
  lng: 3.06,
  locationName: "العاصمة",
  wilaya: "الجزائر",
  description: "حريق غابة",
  severity: "critical",
  status: "verified",
  timestamp: new Date().toISOString(),
  consensusCount: 3,
  distance: 1.2,
  isNear: true,
  thresholdKm: 10,
}];

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  document.documentElement.removeAttribute("dir");
  document.documentElement.lang = "en";
});

describe.each([
  { dir: "rtl", lang: "ar", isArabic: true },
  { dir: "ltr", lang: "fr", isArabic: false },
] as const)("application shell axe ($dir)", ({ dir, lang, isArabic }) => {
  it("has no detectable axe violations", async () => {
    document.documentElement.dir = dir;
    document.documentElement.lang = lang;
    const { container } = render(
      <main dir={dir} lang={lang}>
        <HeaderBar
          isArabic={isArabic}
          lang={isArabic ? "ar" : "fr"}
          notifications={[]}
          lastRefreshed={Date.now()}
          lastBackendContact={Date.now()}
          datasetHealth={datasetHealth}
          loading={false}
          meshStatus="online"
          meshNodeCount={1}
          onToggleLang={() => {}}
          onRefresh={() => {}}
          onMarkRead={() => {}}
        />
        <ProximityAlertBar isArabic={isArabic} activeAlerts={activeAlerts} isMuted={false} onToggleMute={() => {}} onShowThreat={() => {}} />
        <LocationStatusBar
          isArabic={isArabic}
          userLocation={null}
          geoError={null}
          isLocating={false}
          isLocationStale={false}
          lastFixAt={null}
          lastFixAccuracy={null}
          onRequestLocation={() => {}}
          locationSharingConsent={false}
          onToggleLocationConsent={() => {}}
        />
        <TabBar isArabic={isArabic} activeTab="home" privilegedTabVisible={false} rosterVisible={false} onSelectTab={() => {}} />
        <section id="panel-home" role="tabpanel" aria-labelledby="tab-trigger-home" aria-label={isArabic ? "المحتوى الرئيسي" : "Contenu principal"} />
        <SosFab isArabic={isArabic} onTrigger={() => {}} />
        <AppFooter isArabic={isArabic} />
      </main>,
    );

    const results = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
    expect(results.violations.map(({ id, nodes }) => ({ id, targets: nodes.map((node) => node.target) }))).toEqual([]);
  });
});

// Keep the existing visibility order and exercise Radix's directional focus
// against App's controlled selected tab, rather than local duplicate state.
describe.each([true, false])("shell navigation (Arabic=%s)", isArabic => {
  it.each([[false, false], [false, true], [true, false], [true, true]])("preserves visibility: command=%s roster=%s", async (privilegedTabVisible, rosterVisible) => {
    render(<TabBar isArabic={isArabic} activeTab="home" privilegedTabVisible={privilegedTabVisible} rosterVisible={rosterVisible} onSelectTab={() => {}} />);
    const expected = ["home", "map", "radar", "report", "volunteer", "team", "guides", "evac", ...(privilegedTabVisible ? ["command", "admin"] : []), ...(rosterVisible ? ["roster"] : []), ...(!privilegedTabVisible ? ["admin"] : [])];
    expect(screen.getAllByRole("tab").map(tab => tab.id.split("-trigger-")[1])).toEqual(expected);
    // Radix initially makes its tablist the entry stop, then assigns a
    // trigger stop after focus enters the group.
    screen.getAllByRole("tab")[0].focus();
    await vi.waitFor(() => expect(screen.getAllByRole("tab").filter(tab => tab.tabIndex === 0)).toHaveLength(1));
  });

  it("selects with directional arrows and retains one tab stop", async () => {
    function Navigation() {
      const [activeTab, setActiveTab] = useState<TabId>("home");
      return <TabBar isArabic={isArabic} activeTab={activeTab} privilegedTabVisible={false} rosterVisible={false} onSelectTab={setActiveTab} />;
    }
    render(<Navigation />);
    const tabs = screen.getAllByRole("tab");
    tabs[0].focus();
    fireEvent.keyDown(tabs[0], { key: isArabic ? "ArrowLeft" : "ArrowRight" });
    await vi.waitFor(() => expect(tabs[1]).toHaveAttribute("aria-selected", "true"));
    expect(tabs[1]).toHaveFocus();
    expect(tabs.filter(tab => tab.tabIndex === 0)).toEqual([tabs[1]]);
    fireEvent.keyDown(tabs[1], { key: "End" });
    await vi.waitFor(() => expect(tabs.at(-1)).toHaveAttribute("aria-selected", "true"));
    fireEvent.keyDown(tabs.at(-1)!, { key: "Home" });
    await vi.waitFor(() => expect(tabs[0]).toHaveAttribute("aria-selected", "true"));
  });
});
