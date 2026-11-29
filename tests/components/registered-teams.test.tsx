import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import RegisteredTeams from "../../src/components/command/RegisteredTeams";
import { RegisteredTeam } from "../../src/components/command/registeredTeams";

/**
 * Team Mode (Phase 1) — the registered-teams command panel: roster render,
 * dispatch by teamId, and join-code minting flow.
 */

const TEAM_A: RegisteredTeam = {
  teamId: "team-a1",
  name: "Unité Béjaïa",
  nameAr: "وحدة بجاية",
  type: "protection_civile",
  baseLat: null,
  baseLng: null,
  active: true,
  blockedPrincipals: [],
  pendingPrincipalBlocks: [],
  members: [
    {
      memberId: "tm-m1",
      name: "فريق الجبل",
      joinedAt: null,
      lastSeenAt: Date.now() - 10_000,
      online: true,
      lat: 36.751,
      lng: 5.071,
      accuracy: 8,
      heading: null,
      speed: 5.5,
      batteryPct: 64,
      trail: [
        { lat: 36.75, lng: 5.07, t: Date.now() - 60_000 },
        { lat: 36.751, lng: 5.071, t: Date.now() - 10_000 },
      ],
    },
    { memberId: "tm-m2", name: "منسحب", joinedAt: null, lastSeenAt: Date.now() - 3_600_000, online: false, lat: 36.5, lng: 5.0, accuracy: null, heading: null, speed: null, batteryPct: null, trail: [] },
  ],
  activeMission: null,
};

const SOS = [
  { id: "sos-77", status: "active", name: "المحتجز أحمد", lat: 36.8, lng: 5.1, timestamp: new Date().toISOString() },
] as any;

function setup(teams: RegisteredTeam[] = [TEAM_A], opts: { refreshing?: boolean } = {}) {
  const onDispatch = vi.fn(async () => true);
  const onTeamsChanged = vi.fn(async () => {});
  const notify = vi.fn();
  const jsx = (currentTeams: RegisteredTeam[] = teams, o: { refreshing?: boolean } = opts) => (
    <RegisteredTeams
      isArabic
      teams={currentTeams}
      sosCalls={SOS}
      dispatchLoading={false}
      refreshing={o.refreshing ?? false}
      lastUpdated={o.refreshing ? null : 1_700_000_000_000}
      onDispatch={onDispatch}
      onTargetMember={vi.fn()}
      onTeamsChanged={onTeamsChanged}
      onSessionExpired={vi.fn()}
      notify={notify}
    />
  );
  const result = render(jsx());
  return {
    onDispatch,
    onTeamsChanged,
    notify,
    rerender: (o: { refreshing?: boolean } = {}) => result.rerender(jsx(teams, o)),
    rerenderTeams: (nextTeams: RegisteredTeam[]) => result.rerender(jsx(nextTeams)),
  };
}

beforeEach(() => {
  vi.restoreAllMocks();
});

describe("RegisteredTeams", () => {
  it("renders registered teams with member chips and online state", () => {
    setup();
    expect(screen.getByText("وحدة بجاية")).toBeInTheDocument();
    expect(screen.getByText(/فريق الجبل/)).toBeInTheDocument();
    expect(screen.getByText(/منسحب/)).toBeInTheDocument();
    expect(screen.getByText(/1 عضو متصل/)).toBeInTheDocument();
  });

  it("shows the empty-state hint when no teams exist", () => {
    setup([]);
    expect(screen.getByText(/لا توجد فرق مسجلة بعد/)).toBeInTheDocument();
  });

  it("dispatches the registered team by teamId with notes after an explicit SOS selection", async () => {
    const { onDispatch } = setup();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "sos-77" } });
    fireEvent.change(screen.getByPlaceholderText("تعليمات (اختياري)..."), { target: { value: "انطلقوا" } });
    fireEvent.click(screen.getByRole("button", { name: /توجيه/ }));
    await waitFor(() => expect(onDispatch).toHaveBeenCalledWith("team-a1", "sos-77", "انطلقوا"));
  });

  it("ARC-W3: refuses to dispatch without an explicit SOS selection — no silent auto-pick", async () => {
    const { onDispatch } = setup();
    const btn = screen.getByRole("button", { name: /توجيه/ });
    expect(btn).toBeDisabled();
    fireEvent.click(btn);
    expect(onDispatch).not.toHaveBeenCalled();
  });

  it("ARC-W3: the success chip NAMES the SOS the team was sent to", async () => {
    setup();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "sos-77" } });
    fireEvent.click(screen.getByRole("button", { name: /توجيه/ }));
    await waitFor(() => expect(screen.getByText(/✓ تم توجيه الفريق إلى المحتجز أحمد/)).toBeInTheDocument());
  });

  it("mints a join code and displays it for copying", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/join-code")) {
        return new Response(JSON.stringify({ code: "ABC2345X", teamId: "team-a1", expiresAt: Date.now() + 86_400_000, maxUses: 12 }), { status: 201 });
      }
      return new Response("{}", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);
    setup();
    fireEvent.click(screen.getByRole("button", { name: /رمز انضمام/ }));
    await waitFor(() => expect(screen.getByText("ABC2345X")).toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledWith("/api/teams/team-a1/join-code", expect.objectContaining({ method: "POST" }));
  });

  it("shows the create-team form and posts the registration", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ teamId: "team-new" }), { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    const { onTeamsChanged } = setup([]);
    fireEvent.click(screen.getByRole("button", { name: /تسجيل فريق/ }));
    fireEvent.change(screen.getByPlaceholderText("الاسم بالفرنسية (Unité Béjaïa)"), { target: { value: "Unité Alger" } });
    fireEvent.change(screen.getByPlaceholderText("الاسم بالعربية"), { target: { value: "وحدة الجزائر" } });
    fireEvent.click(screen.getByRole("button", { name: "تسجيل" }));
    await waitFor(() => expect(onTeamsChanged).toHaveBeenCalled());
    expect(fetchMock).toHaveBeenCalledWith("/api/teams", expect.objectContaining({ method: "POST" }));
    expect(fetchMock).toHaveBeenCalledWith("/api/teams", expect.objectContaining({ method: "POST", body: expect.stringContaining('"name":"Unité Alger"') }));
    expect(fetchMock).toHaveBeenCalledWith("/api/teams", expect.objectContaining({ method: "POST", body: expect.stringContaining('"nameAr":"وحدة الجزائر"') }));
    expect(fetchMock).toHaveBeenCalledWith("/api/teams", expect.objectContaining({ method: "POST", body: expect.stringContaining('"type":"protection_civile"') }));
  });

  it("shows the active mission when the team is busy (no dispatch controls)", () => {
    const busy = { ...TEAM_A, activeMission: { sosId: "sos-77", phase: "en_route", since: 123 } };
    setup([busy]);
    expect(screen.getByText(/مهمة جارية على بلاغ/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /توجيه/ })).not.toBeInTheDocument();
  });

  it("B3: busy team exposes the force-clear-mission lever and calls DELETE on confirm", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const busy = { ...TEAM_A, activeMission: { sosId: "sos-77", phase: "en_route", since: 123 } };
    const { onTeamsChanged } = setup([busy]);
    fireEvent.click(screen.getByRole("button", { name: /إلغاء المهمة/ }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/teams/team-a1/mission", expect.objectContaining({ method: "DELETE" })));
    await waitFor(() => expect(onTeamsChanged).toHaveBeenCalled());
    confirmSpy.mockRestore();
  });

  it("B3: deactivate lever PATCHes active:false after confirm", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const { onTeamsChanged } = setup();
    fireEvent.click(screen.getByTitle("تعطيل الفريق"));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/teams/team-a1", expect.objectContaining({ method: "PATCH", body: expect.stringContaining('"active":false') })));
    await waitFor(() => expect(onTeamsChanged).toHaveBeenCalled());
    confirmSpy.mockRestore();
  });

  it("B2: blocked devices render with an unblock lever that POSTs blocked:false", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const blockedTeam = { ...TEAM_A, blockedPrincipals: ["principal-blocked-one"] };
    const { onTeamsChanged } = setup([blockedTeam]);
    expect(screen.getByText(/أجهزة محجوبة \(1\)/)).toBeInTheDocument();
    fireEvent.click(screen.getByTitle("فك الحجب"));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/teams/team-a1/block-principal", expect.objectContaining({ method: "POST", body: expect.stringContaining("principal-blocked-one") })));
    expect(fetchMock).toHaveBeenCalledWith("/api/teams/team-a1/block-principal", expect.objectContaining({ method: "POST", body: expect.stringContaining('"blocked":false') }));
    await waitFor(() => expect(onTeamsChanged).toHaveBeenCalled());
  });

  it("B1/B2: member removal offers the block step and sends blockPrincipal:true when confirmed", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const { onTeamsChanged } = setup();
    fireEvent.click(screen.getAllByTitle("إزالة العضو")[0]);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/teams/team-a1/members/tm-m1", expect.objectContaining({ method: "DELETE", body: expect.stringContaining('"blockPrincipal":true') })));
    await waitFor(() => expect(onTeamsChanged).toHaveBeenCalled());
    confirmSpy.mockRestore();
  });

  it("F001: keeps a persisted failed device block visible after a roster reload and clears it after retry", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith("/members/tm-m1")) {
        return new Response(JSON.stringify({
          code: "PRINCIPAL_BLOCK_INCOMPLETE", ok: false, tokenRevoked: true,
          gpsPurged: true, blockedPrincipal: false, principal: "principal-abc123",
        }), { status: 503 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { onTeamsChanged, notify, rerenderTeams } = setup();

    fireEvent.click(screen.getAllByTitle("إزالة العضو")[0]);
    await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.stringMatching(/تمت إزالة .* لكن الحجب لم يكتمل/), "warning"));
    expect(onTeamsChanged).toHaveBeenCalledTimes(1);

    rerenderTeams([{ ...TEAM_A, pendingPrincipalBlocks: ["principal-abc123"] }]);
    expect(await screen.findByRole("status")).toHaveTextContent("حجب الجهاز غير مكتمل");

    fireEvent.click(screen.getByRole("button", { name: "إعادة محاولة حجب الجهاز" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      "/api/teams/team-a1/block-principal",
      expect.objectContaining({ method: "POST", body: expect.stringContaining('"blocked":true') })
    ));
    await waitFor(() => expect(onTeamsChanged).toHaveBeenCalledTimes(2));
    rerenderTeams([TEAM_A]);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("W4: shows the refreshing indicator only while a roster fetch is in flight", () => {
    setup([TEAM_A], { refreshing: true });
    expect(screen.getByTestId("teams-refreshing")).toBeInTheDocument();
  });

  it("W4: no refreshing indicator once the roster fetch has landed", () => {
    setup([TEAM_A]);
    expect(screen.queryByTestId("teams-refreshing")).not.toBeInTheDocument();
    expect(screen.getByText(/آخر تحديث/)).toBeInTheDocument();
  });

  it("W4: the indicator disappears when the refresh completes", () => {
    const { rerender } = setup([TEAM_A], { refreshing: true });
    expect(screen.getByTestId("teams-refreshing")).toBeInTheDocument();
    rerender({ refreshing: false });
    expect(screen.queryByTestId("teams-refreshing")).not.toBeInTheDocument();
  });

  it("W5: an expired join code renders the منتهي state, a live one shows the countdown", () => {
    const expired = { ...TEAM_A };
    setup([expired]);
    // no code minted yet — mint one that is already expired
    const fetchMock = vi.fn(async (url: string) => new Response(JSON.stringify({ code: "EXPIRED1", teamId: "team-a1", expiresAt: Date.now() - 1000, maxUses: 12 }), { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    fireEvent.click(screen.getByRole("button", { name: /رمز انضمام/ }));
    return waitFor(() => {
      expect(screen.getByText("EXPIRED1")).toBeInTheDocument();
      expect(screen.getByText("منتهي")).toBeInTheDocument();
    });
  });

  it("W5: a live join code shows the countdown, not منتهي", async () => {
    const fetchMock = vi.fn(async (url: string) => new Response(JSON.stringify({ code: "LIVE1234", teamId: "team-a1", expiresAt: Date.now() + 3 * 86_400_000, maxUses: 12 }), { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    setup();
    fireEvent.click(screen.getByRole("button", { name: /رمز انضمام/ }));
    // Regex, never an exact countdown text: the exact text flips on a few
    // milliseconds of mint-to-render latency (24 h reads "1ي 0س" at ε = 0
    // but "23س 59د" at ε = 5 ms).
    await waitFor(() => expect(screen.getByText(/ينتهي خلال \d+ي/)).toBeInTheDocument());
    expect(screen.queryByText("منتهي")).not.toBeInTheDocument();
  });

  it("W5: a live join code flips to منتهي once its expiry passes", async () => {
    vi.useFakeTimers();
    try {
      const fetchMock = vi.fn(async (url: string) => new Response(JSON.stringify({ code: "LIVE1234", teamId: "team-a1", expiresAt: Date.now() + 60_000, maxUses: 12 }), { status: 201 }));
      vi.stubGlobal("fetch", fetchMock);
      const { rerender } = setup();
      fireEvent.click(screen.getByRole("button", { name: /رمز انضمام/ }));
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      expect(screen.getByText(/ينتهي خلال/)).toBeInTheDocument();
      await act(async () => { await vi.advanceTimersByTimeAsync(61_000); });
      rerender();
      expect(screen.getByText("منتهي")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});
