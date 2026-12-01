import type { Preview } from "@storybook/react-vite";
import "../src/index.css";
const preview: Preview = {
  initialGlobals: { direction: "rtl" },
  globalTypes: { direction: { description: "Locale and reading direction", toolbar: { icon: "globe", items: [{ value: "rtl", title: "العربية RTL" }, { value: "ltr", title: "Français LTR" }] } } },
  decorators: [(Story, context) => {
    const dir = context.globals.direction === "ltr" ? "ltr" : "rtl";
    document.documentElement.dir = dir;
    document.documentElement.lang = dir === "rtl" ? "ar" : "fr";
    if (context.title.startsWith("Observatory/")) {
      return <div dir={dir} lang={dir === "rtl" ? "ar" : "fr"} className="min-h-dvh bg-page p-6 font-sans text-foreground">{!["Observatory/Central Command", "Observatory/Management"].includes(context.title) && <h1 className="sr-only">{dir === "rtl" ? "المرصد" : "Observatoire"}</h1>}<Story /></div>;
    }
    return <main dir={dir} lang={dir === "rtl" ? "ar" : "fr"} className="min-h-dvh bg-page p-6 font-sans text-foreground"><h1 className="sr-only">Foundation</h1><h2 className="sr-only">{context.title}</h2><Story /></main>;
  }],
  parameters: { backgrounds: { options: { dark: { name: "Emergency dark", value: "#0a0505" } } }, a11y: { test: "error" } },
};
export default preview;
