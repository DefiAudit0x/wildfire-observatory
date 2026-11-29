// Fix 34 (SPN-1): fetchAudio called onAudioError only from the catch — a
// non-OK HTTP response and an OK response without an audioUrl both fell
// through silently. The panel rides a raw fetch (not apiFetch); real timers
// throughout (useNowTick(30_000) — no fake timers).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, fireEvent, waitFor } from "@testing-library/react";
import SosPanel from "../../src/components/command/SosPanel";
import type { TrappedSOS } from "../../src/types";

const sos = (): TrappedSOS => ({
  id: "SOS-1",
  deviceId: "DEV-1",
  lat: 36.7,
  lng: 5.0,
  name: "متطوع 1",
  phone: "0550000001",
  hasAudio: true,
  status: "active",
  timestamp: new Date().toISOString(),
});

const stubFetch = (res: Response) => {
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit): Promise<Response> => res);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
};

const renderPanel = (onAudioError: () => void) =>
  render(
    <SosPanel
      isArabic={true}
      sosCalls={[sos()]}
      dispatchLoading={false}
      teamsLoaded={true}
      registeredTeams={[]}
      onDispatch={async () => true}
      onResolve={() => {}}
      onFocusSos={() => {}}
      onAudioError={onAudioError}
    />
  );

describe("SosPanel audio loading (Fix 34 — SPN-1)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("404 calls onAudioError once", async () => {
    stubFetch(new Response(JSON.stringify({}), { status: 404 }));
    const onAudioError = vi.fn(() => {});
    renderPanel(onAudioError);
    fireEvent.click(screen.getByText("استماع للتسجيل الصوتي"));
    await waitFor(() => expect(onAudioError).toHaveBeenCalledTimes(1));
  });

  it("500 calls onAudioError once", async () => {
    stubFetch(new Response(JSON.stringify({}), { status: 500 }));
    const onAudioError = vi.fn(() => {});
    renderPanel(onAudioError);
    fireEvent.click(screen.getByText("استماع للتسجيل الصوتي"));
    await waitFor(() => expect(onAudioError).toHaveBeenCalledTimes(1));
  });

  it("200 without an audioUrl calls onAudioError once", async () => {
    stubFetch(new Response(JSON.stringify({}), { status: 200 }));
    const onAudioError = vi.fn(() => {});
    renderPanel(onAudioError);
    fireEvent.click(screen.getByText("استماع للتسجيل الصوتي"));
    await waitFor(() => expect(onAudioError).toHaveBeenCalledTimes(1));
  });

  it("200 with an audioUrl renders the player and never calls onAudioError (control)", async () => {
    stubFetch(new Response(JSON.stringify({ audioUrl: "https://example.test/audio.mp3" }), { status: 200 }));
    const onAudioError = vi.fn(() => {});
    renderPanel(onAudioError);
    fireEvent.click(screen.getByText("استماع للتسجيل الصوتي"));
    await waitFor(() => expect(screen.getByText(/الاستغاثة الصوتية المسجلة/)).toBeTruthy());
    expect(onAudioError).not.toHaveBeenCalled();
  });

  it("renders an active roster dispatch when the SOS snapshot has no dispatchedTeams", () => {
    render(
      <SosPanel
        isArabic={true}
        sosCalls={[sos()]}
        dispatchLoading={false}
        teamsLoaded={true}
        registeredTeams={[{
          teamId: "TEAM-1",
          name: "Team 1",
          nameAr: "فريق 1",
          type: "protection_civile",
          baseLat: null,
          baseLng: null,
          active: true,
          blockedPrincipals: [],
          members: [],
          activeMission: { sosId: "SOS-1", phase: "en_route", since: Date.now() - 7 * 60_000 },
        }]}
        onDispatch={async () => true}
        onResolve={() => {}}
        onFocusSos={() => {}}
      />
    );

    expect(screen.getByText("الفرق الموجهة:")).toBeTruthy();
    expect(screen.getByText(/فريق 1/)).toBeTruthy();
    expect(screen.getByText("أُرسلت قبل 7 د")).toBeTruthy();
  });
});


describe("SOS roster readiness", () => {
  it("shows unknown dispatch until the first successful roster load, including failed initial polls", () => {
    const props = {
      isArabic: false, sosCalls: [sos()], dispatchLoading: false, registeredTeams: [],
      onDispatch: async () => true, onResolve: () => {}, onFocusSos: () => {},
    };
    const { rerender } = render(<SosPanel {...props} teamsLoaded={false} />);
    expect(screen.queryByText(/En attente/)).toBeNull();
    expect(screen.queryByText(/sans dispatch/)).toBeNull();
    expect(screen.getByText("Chargement des équipes…")).toBeTruthy();
    // A failed initial poll changes neither roster nor loaded state.
    rerender(<SosPanel {...props} teamsLoaded={false} />);
    expect(screen.queryByText(/En attente/)).toBeNull();
    rerender(<SosPanel {...props} teamsLoaded={true} />);
    expect(screen.getByText(/En attente/)).toBeTruthy();
    expect(screen.getByText("1 sans dispatch")).toBeTruthy();
    // Failures after success retain the last loaded roster/state.
    rerender(<SosPanel {...props} teamsLoaded={true} />);
    expect(screen.getByText(/En attente/)).toBeTruthy();
  });

  it("uses active roster names instead of stale dispatch snapshot names", () => {
    const call = { ...sos(), dispatchedTeams: [{
      teamId: "OLD", teamNameAr: "قديم", teamNameFr: "Stale team",
      type: "volunteers" as const, status: "en_route" as const, dispatchedAt: new Date().toISOString(),
    }] };
    const base = { type: "volunteers" as const, baseLat: null, baseLng: null,
      active: true, blockedPrincipals: [], members: [] };
    render(<SosPanel isArabic={false} sosCalls={[call]} teamsLoaded={true} dispatchLoading={false}
      registeredTeams={[
        { ...base, teamId: "NEW", name: "Current team", nameAr: "حالي",
          activeMission: { sosId: "SOS-1", phase: "en_route", since: Date.now() - 8 * 60_000 } },
        { ...base, teamId: "CLEARED", name: "Cleared team", nameAr: "منتهي",
          activeMission: { sosId: "SOS-1", phase: "cleared", since: Date.now() } },
        { ...base, teamId: "INACTIVE", name: "Inactive team", nameAr: "معطل", active: false,
          activeMission: { sosId: "SOS-1", phase: "en_route", since: Date.now() } },
      ]}
      onDispatch={async () => true} onResolve={() => {}} onFocusSos={() => {}} />);
    expect(screen.getByText(/Current team/)).toBeTruthy();
    expect(screen.getByText("Dépêchée il y a 8 min")).toBeTruthy();
    expect(screen.queryByText(/Stale team|Cleared team|Inactive team/)).toBeNull();
  });
});

describe("round2 SOS dispatch information and feedback", () => {
  const team = { teamId: "TEAM-1", name: "Available team", nameAr: "فريق", type: "protection_civile" as const,
    baseLat: null, baseLng: null, active: true, blockedPrincipals: [], members: [], activeMission: null };
  const props = { isArabic: false, dispatchLoading: false, teamsLoaded: true, registeredTeams: [team],
    onResolve: () => {}, onFocusSos: () => {} };
  it("F025: shows text-only rescue instructions and the submitted location-age warning", () => {
    const text = "⚠ موقع قديم — منذ 900 ث — Two children at north gate <b>help</b>";
    render(<SosPanel {...props} sosCalls={[{ ...sos(), hasAudio: false, textMessage: text }]} onDispatch={async () => true} />);
    expect(screen.getByText(text)).toBeTruthy();
    expect(screen.getByText("Pas de vocal")).toBeTruthy();
    expect(document.querySelector("b")).toBeNull();
  });
  it.each([false, true])("F027: a failed quick dispatch is visible and can be retried (throws=%s)", async (throws) => {
    const onDispatch = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
    if (throws) onDispatch.mockReset().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(true);
    render(<SosPanel {...props} sosCalls={[sos()]} onDispatch={onDispatch} />);
    fireEvent.click(screen.getByText("Dépêcher secours"));
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "TEAM-1" } });
    fireEvent.click(screen.getByText("Envoyer"));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/non acceptée/));
    expect(screen.getByText("Envoyer")).toBeEnabled();
    fireEvent.click(screen.getByText("Envoyer"));
    await waitFor(() => expect(onDispatch).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });
});

describe("CR-09: dispatch result ownership", () => {
  it.each(["false", "throw", "success"])("late %s from cancelled A cannot modify B", async (outcome) => {
    let finish!: (ok: boolean) => void; let fail!: (error: Error) => void;
    const pending = new Promise<boolean>((resolve, reject) => { finish = resolve; fail = reject; });
    render(<SosPanel isArabic={false} sosCalls={[sos(), { ...sos(), id: "SOS-2" }]}
      dispatchLoading={false} teamsLoaded={true} registeredTeams={[{
        teamId: "t1", name: "Team One", nameAr: "فريق", type: "protection_civile", active: true,
        baseLat: null, baseLng: null, blockedPrincipals: [], members: [], activeMission: null,
      }]} onDispatch={() => pending} onResolve={() => {}} onFocusSos={() => {}} />);
    fireEvent.click(screen.getAllByText("Dépêcher secours")[0]);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "t1" } });
    fireEvent.click(screen.getByText("Envoyer"));
    fireEvent.click(screen.getByText("Annuler"));
    fireEvent.click(screen.getAllByText("Dépêcher secours")[1]);
    await act(async () => { if (outcome === "throw") fail(new Error("offline")); else finish(outcome === "success"); });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("Annuler")).toBeTruthy();
  });
});
