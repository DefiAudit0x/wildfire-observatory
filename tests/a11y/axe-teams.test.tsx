import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import axe from "axe-core";
import TeamPanel from "../../src/components/TeamPanel";

const session = {
  token: "tok-1",
  memberId: "tm-1",
  teamId: "team-a1",
  teamName: "Unité Béjaïa",
  teamNameAr: "وحدة بجاية",
  name: "عارة 1",
};

beforeEach(() => {
  sessionStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === "/api/teams/session") return new Response(JSON.stringify({ ...session, mission: { sosId: "sos-77", phase: "en_route", since: 1000 }, heartbeatIntervalMs: 15000 }), { status: 200 });
    if (url === "/api/teams/heartbeat") return new Response(JSON.stringify({ ok: true, serverTime: Date.now(), heartbeatIntervalMs: 15000, mission: { sosId: "sos-77", phase: "en_route", since: 1000 } }), { status: 200 });
    return new Response("{}", { status: 200 });
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.documentElement.lang = "en";
  document.documentElement.removeAttribute("dir");
});

describe.each([
  { dir: "rtl", lang: "ar" },
  { dir: "ltr", lang: "fr" },
] as const)("team experience accessibility ($dir)", ({ dir, lang }) => {
  it("audits the join form", async () => {
    document.documentElement.dir = dir;
    document.documentElement.lang = lang;
    render(<main lang={lang} dir={dir}><h1>{lang === "ar" ? "فريقي الميداني" : "Mon Équipe Terrain"}</h1><TeamPanel lang={lang} /></main>);
    expect(await screen.findByLabelText(lang === "ar" ? /رمز الفريق/ : /Code d'équipe/)).toBeInTheDocument();
    const result = await axe.run(document.body, { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } });
    expect(result.violations.map(({ id, nodes }) => ({ id, targets: nodes.map(({ target }) => target) }))).toEqual([]);
  });

  it("audits the restored field session", async () => {
    document.documentElement.dir = dir;
    document.documentElement.lang = lang;
    sessionStorage.setItem("observatory_team_session", JSON.stringify(session));
    render(<main lang={lang} dir={dir}><h1>{lang === "ar" ? "فريقي الميداني" : "Mon Équipe Terrain"}</h1><TeamPanel lang={lang} /></main>);
    expect(await screen.findByText(lang === "ar" ? "وحدة بجاية" : "Unité Béjaïa")).toBeInTheDocument();
    const result = await axe.run(document.body, { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } });
    expect(result.violations.map(({ id, nodes }) => ({ id, targets: nodes.map(({ target }) => target) }))).toEqual([]);
  });
});
