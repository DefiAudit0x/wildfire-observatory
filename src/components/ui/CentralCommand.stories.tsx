import type { Meta, StoryObj } from "@storybook/react-vite";
import "leaflet/dist/leaflet.css";
import CentralCommand from "../CentralCommand";
import { commandFixtureFetch, commandReports, commandSos } from "./fixtures/command";

function CommandExperience({ lang = "ar" }: { lang?: "ar" | "fr"; unlocked?: boolean }) {
  return <main className="min-h-screen bg-page p-6 text-text" dir={lang === "ar" ? "rtl" : "ltr"} lang={lang}>
    <h1 className="sr-only">{lang === "ar" ? "المرصد" : "Observatoire"}</h1>
    <CentralCommand lang={lang} reports={commandReports} satellites={[]} sosCalls={commandSos} userLocation={null} />
  </main>;
}

const meta = {
  title: "Observatory/Central Command",
  component: CommandExperience,
  args: { lang: "ar", unlocked: false },
  beforeEach: ({ args }) => {
    const originalFetch = window.fetch;
    window.fetch = (input, init) => commandFixtureFetch(input, args.unlocked ?? false, init);
    return () => { window.fetch = originalFetch; };
  },
} satisfies Meta<typeof CommandExperience>;
export default meta;
type Story = StoryObj<typeof meta>;
export const ArabicLocked: Story = { globals: { direction: "rtl" } };
export const FrenchLocked: Story = { args: { lang: "fr" }, globals: { direction: "ltr" } };
export const ArabicUnlocked: Story = { args: { unlocked: true }, globals: { direction: "rtl" } };
export const FrenchUnlocked: Story = { args: { lang: "fr", unlocked: true }, globals: { direction: "ltr" } };
