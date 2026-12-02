import type { Meta, StoryObj } from "@storybook/react-vite";
import TeamPanel from "../TeamPanel";

// Fixture identity and mission match tests/components/team-panel.test.tsx.
const mission = { sosId: "sos-77", phase: "en_route", since: 1000 };
const session = {
  token: "tok-1",
  memberId: "tm-1",
  teamId: "team-a1",
  teamName: "Unité Béjaïa",
  teamNameAr: "وحدة بجاية",
  name: "عارة 1",
};

function TeamExperience({ lang = "ar" }: { lang?: "ar" | "fr"; activeSession?: boolean }) {
  return <main className="mx-auto w-full max-w-3xl" lang={lang} dir={lang === "ar" ? "rtl" : "ltr"}><TeamPanel lang={lang} /></main>;
}

const meta = {
  title: "Observatory/Teams",
  component: TeamExperience,
  args: { lang: "ar", activeSession: false },
  beforeEach: ({ args }) => {
    const previousSession = sessionStorage.getItem("observatory_team_session");
    const originalFetch = window.fetch;
    const geoDescriptor = Object.getOwnPropertyDescriptor(navigator, "geolocation");
    if (args.activeSession) sessionStorage.setItem("observatory_team_session", JSON.stringify(session));
    else sessionStorage.removeItem("observatory_team_session");
    window.fetch = async (input) => {
      const url = String(input);
      if (url === "/api/teams/join") {
        sessionStorage.setItem("observatory_team_session", JSON.stringify(session));
        return new Response(JSON.stringify({ ...session, tokenTtlSeconds: 43200, mission, heartbeatIntervalMs: 15000 }), { status: 200 });
      }
      if (url === "/api/teams/session") {
        return new Response(JSON.stringify({ ...session, mission, heartbeatIntervalMs: 15000 }), { status: 200 });
      }
      if (url === "/api/teams/heartbeat") {
        return new Response(JSON.stringify({ ok: true, serverTime: Date.now(), heartbeatIntervalMs: 15000, mission }), { status: 200 });
      }
      if (url === "/api/teams/mission/phase") {
        return new Response(JSON.stringify({ ok: true, mission: { ...mission, phase: "on_scene" } }), { status: 200 });
      }
      if (url === "/api/teams/leave") {
        return new Response(JSON.stringify({ ok: true, mission: null }), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    };
    Object.defineProperty(navigator, "geolocation", { configurable: true, value: undefined });
    return () => {
      window.fetch = originalFetch;
      if (geoDescriptor) Object.defineProperty(navigator, "geolocation", geoDescriptor);
      else Reflect.deleteProperty(navigator, "geolocation");
      if (previousSession === null) sessionStorage.removeItem("observatory_team_session");
      else sessionStorage.setItem("observatory_team_session", previousSession);
    };
  },
} satisfies Meta<typeof TeamExperience>;

export default meta;
type Story = StoryObj<typeof meta>;
export const ArabicRTL: Story = { args: { lang: "ar", activeSession: false }, globals: { direction: "rtl" } };
export const FrenchLTR: Story = { args: { lang: "fr", activeSession: false }, globals: { direction: "ltr" } };
export const ArabicActiveSession: Story = { args: { lang: "ar", activeSession: true }, globals: { direction: "rtl" } };
export const FrenchActiveSession: Story = { args: { lang: "fr", activeSession: true }, globals: { direction: "ltr" } };
