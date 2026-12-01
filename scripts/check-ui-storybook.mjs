import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { chromium } from "@playwright/test";
import axe from "axe-core";

// Independent from the app/emulator. Run after npm run storybook:build.
const root = resolve("storybook-static");
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml" };
const server = createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url ?? "/", "http://localhost").pathname);
    const file = resolve(root, `.${pathname === "/" ? "/index.html" : pathname}`);
    if (!file.startsWith(root + sep)) { response.writeHead(403).end(); return; }
    const contents = await readFile(file);
    response.writeHead(200, { "Content-Type": types[extname(file)] ?? "application/octet-stream" }).end(contents);
  } catch { response.writeHead(404).end(); }
});
let browser;
try {
  await new Promise((resolveReady, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolveReady); });
  const address = server.address();
  assert(address && typeof address !== "string");
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const runtimeErrors = [];
  page.on("pageerror", error => runtimeErrors.push(error.message));
  const storyIndex = JSON.parse(await readFile(resolve(root, "index.json"), "utf8"));
  let scans = 0;
  if (!process.argv.includes("--phase9-only")) {
  const primitives = process.argv.includes("--shell-only") ? [] : ["Button", "Input", "Textarea", "Select", "Card", "Dialog", "Tabs", "Tooltip", "DropdownMenu", "Popover", "Skeleton", "Alert", "Table", "Badge", "Toast"];
  for (const dir of ["rtl", "ltr"]) {
    for (const name of primitives) {
      const story = `foundation-${name.toLowerCase()}--${dir === "rtl" ? "arabic-rtl" : "french-ltr"}`;
      await page.goto(`http://127.0.0.1:${address.port}/iframe.html?id=${story}&viewMode=story`);
      await page.locator("#storybook-root > main").waitFor();
      await page.waitForFunction(expected => document.documentElement.dir === expected, dir);
      if (["Dialog", "DropdownMenu", "Popover"].includes(name)) {
        await page.getByRole("button").first().click();
        await page.getByRole(name === "DropdownMenu" ? "menu" : "dialog").waitFor();
      }
      if (name === "Tooltip") { await page.getByRole("button").hover(); await page.getByRole("tooltip").waitFor(); }
      if (name === "Toast") { await page.getByRole("button").click(); await page.locator("[data-sonner-toast]").waitFor(); }
      // Keep our audit engine separate from the addon's own concurrent scan.
      await page.addScriptTag({ content: axe.source.replaceAll("window.axe", "window.foundationAxe") });
      // The workshop wraps components in a div; landmark layout is a screen concern.
      // All other axe rules, including browser-computed color contrast, remain on.
      const violations = await page.evaluate(async () => (await window.foundationAxe.run(document, { rules: { region: { enabled: false } } })).violations.map(({ id, nodes }) => ({ id, targets: nodes.map(node => node.target), summary: nodes.map(node => node.failureSummary) })));
      assert.deepEqual(violations, [], `${name} ${dir} browser axe violations`);
      scans++;
      if (["Button", "Dialog", "Table"].includes(name)) {
        await page.screenshot({ path: `/tmp/wildfire-phase1-${name.toLowerCase()}-${dir}.png` });
      }
      if (name === "Table") {
        await page.setViewportSize({ width: 390, height: 844 });
        assert.equal(await page.getByRole("table").count(), 1);
        assert.equal(await page.getByRole("columnheader").count(), 2);
        assert.equal(await page.getByRole("cell").count(), 4);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, "mobile table must fit viewport");
        await page.screenshot({ path: `/tmp/wildfire-phase1-table-mobile-${dir}.png` });
        await page.setViewportSize({ width: 1280, height: 900 });
      }
      console.log(`PASS ${name} ${dir} (browser axe including contrast)`);
    }
  }
  // Audit the composed shell with real browser contrast, public/staff visibility,
  // mobile overflow and each existing header disclosure open independently.
  for (const dir of ["rtl", "ltr"]) {
    for (const staff of [false, true]) {
      const story = `shell-application--${staff ? "staff-" + dir : dir === "rtl" ? "arabic-rtl" : "french-ltr"}`;
      await page.goto(`http://127.0.0.1:${address.port}/iframe.html?id=${story}&viewMode=story`);
      await page.getByRole("navigation").waitFor();
      await page.addScriptTag({ content: axe.source.replaceAll("window.axe", "window.foundationAxe") });
      for (const width of [1280, 390]) {
        await page.setViewportSize({ width, height: 900 });
        const audit = async label => {
          const violations = await page.evaluate(async () => (await window.foundationAxe.run(document, { rules: { region: { enabled: false } } })).violations.map(({ id, nodes }) => ({ id, targets: nodes.map(node => node.target), summary: nodes.map(node => node.failureSummary) })));
          assert.deepEqual(violations, [], `Shell ${dir} staff=${staff} width=${width} ${label}`);
          scans++;
        };
        await audit("closed");
        assert.equal(await page.getByRole("tab").count(), staff ? 11 : 9);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, "shell must fit mobile viewport");
        for (const id of ["header-notifications-panel", "header-emergencies-panel", "header-source-health"]) {
          const trigger = page.locator(`[aria-controls="${id}"]`);
          await trigger.click();
          await page.locator(`#${id}`).waitFor();
          await audit(id);
          await trigger.click();
        }
        await page.screenshot({ path: `/tmp/wildfire-phase2-shell-${dir}-${staff ? "staff" : "public"}-${width}.png` });
        console.log(`PASS Shell ${dir} staff=${staff} width=${width} (contrast and disclosures)`);
      }
    }
  }
  // Home and emergency flows: both directions, desktop/mobile, open dialog,
  // sound-test toggle and recording state; these stories stub only SOS APIs.
  for (const dir of ["rtl", "ltr"]) {
    for (const component of ["home", "contacts", "sos"]) {
      await page.goto(`http://127.0.0.1:${address.port}/iframe.html?id=emergency-homeactions--${component}-${dir}&viewMode=story`);
      await page.locator("#storybook-root > main").waitFor();
      await page.addScriptTag({ content: axe.source.replaceAll("window.axe", "window.foundationAxe") });
      const audit = async state => {
        const violations = await page.evaluate(async () => (await window.foundationAxe.run(document, { rules: { region: { enabled: false } } })).violations.map(({ id, nodes }) => ({ id, targets: nodes.map(node => node.target), summary: nodes.map(node => node.failureSummary) })));
        assert.deepEqual(violations, [], `${component} ${dir} ${state}`);
        scans++;
      };
      for (const width of [1280, 390]) {
        await page.setViewportSize({ width, height: 900 });
        await audit(`width=${width}`);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, "emergency screen must fit viewport");
      }
      if (component === "home") {
        await page.locator("#all-services-section button").first().click();
        await audit("services expanded");
      }
      if (component === "sos") {
        const trigger = page.getByRole("button").first();
        await trigger.click();
        await page.getByRole("dialog").waitFor();
        await audit("verified dialog");
        for (let index = 0; index < 8; index++) {
          await page.keyboard.press("Tab");
          assert.equal(await page.getByRole("dialog").evaluate(element => element.contains(document.activeElement)), true, "SOS traps keyboard focus");
        }
        const siren = page.getByRole("button", { name: /اختبار وتجربة|Tester le son/ });
        await siren.click();
        await audit("siren active");
        await page.getByRole("button", { name: /جاري تجربة|Sirène en cours/ }).click();
        await page.getByRole("button", { name: /اضغط لبدء|Commencer l'enregistrement/ }).click();
        await audit("recording");
        await page.keyboard.press("Escape");
        assert.equal(await page.getByRole("dialog").count(), 1, "recording suppresses Escape");
        await page.getByRole("button", { name: dir === "rtl" ? "إغلاق" : "Fermer", exact: true }).first().click();
        // The close is state-driven (React unmounts the dialog); wait for the
        // dialog to leave the DOM before asserting focus, otherwise the check
        // races Radix's focus restoration (flaked once in verification).
        await page.getByRole("dialog").waitFor({ state: "detached" });
        // Radix restores focus asynchronously after the unmount, so poll for
        // the trigger to regain focus instead of asserting immediately —
        // the immediate assert flaked twice in Phase 6 verification even
        // though the dialog, the story and this section are unchanged.
        // (trigger is a Locator; resolve the handle first — a Locator cannot
        // be passed as a waitForFunction argument.)
        const triggerHandle = await trigger.elementHandle();
        await page.waitForFunction(
          (el) => el === document.activeElement,
          triggerHandle,
          { timeout: 5000 },
        );
        assert.equal(await trigger.evaluate(element => element === document.activeElement), true, "SOS restores trigger focus");
      }
      await page.screenshot({ path: `/tmp/wildfire-phase3-${component}-${dir}.png` });
      console.log(`PASS ${component} ${dir} (browser axe including contrast)`);
    }
  }
  // Public observatory data: composed map screen, popup keyboard confirmation,
  // and browser-computed contrast in both directions and at desktop/mobile widths.
  for (const dir of ["rtl", "ltr"]) {
    const story = `observatory-map-public-data--${dir === "rtl" ? "arabic-rtl" : "french-ltr"}`;
    await page.goto(`http://127.0.0.1:${address.port}/iframe.html?id=${story}&viewMode=story`);
    await page.locator(".leaflet-container").waitFor({ timeout: 15000 });
    await page.locator(".custom-citizen-icon").first().waitFor({ timeout: 10000 });
    await page.addScriptTag({ content: axe.source.replaceAll("window.axe", "window.foundationAxe") });
    const marker = page.locator(".custom-citizen-icon").first();
    await marker.focus();
    assert.equal(await marker.evaluate(element => element === document.activeElement), true, "Leaflet marker receives keyboard focus");
    await page.keyboard.press("Enter");
    const confirm = page.getByRole("button", { name: dir === "rtl" ? /تأكيد وجود حريق/ : /Confirmer le feu/ });
    await confirm.waitFor();
    await confirm.focus();
    assert.equal(await confirm.evaluate(element => element === document.activeElement), true, "popup confirmation receives keyboard focus");
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: dir === "rtl" ? "✓ تم التأكيد" : "✓ Confirmé" }).waitFor();
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(100);
      const violations = await page.evaluate(async () => (await window.foundationAxe.run(document, { rules: { region: { enabled: false } } })).violations.map(({ id, nodes }) => ({ id, targets: nodes.map(node => node.target), summary: nodes.map(node => node.failureSummary) })));
      assert.deepEqual(violations, [], `Map public data ${dir} width=${width} browser axe violations`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, "map screen must fit viewport");
      scans++;
      if (width === 1280) await page.screenshot({ path: `/tmp/wildfire-phase4-map-${dir}.png` });
    }
    console.log(`PASS Map public data ${dir} (popup Enter + browser axe including contrast)`);
  }
  // Reporting form: Arabic/French, online/offline queue states, preview image,
  // and the real camera dialog with browser media access held pending.
  for (const dir of ["rtl", "ltr"]) {
    for (const state of ["", "-offline-queue"]) {
      // Story exports are ArabicRTL / FrenchLTR and ArabicOfflineQueue /
      // FrenchOfflineQueue, so the offline-queue ids carry no -rtl/-ltr.
      const storyName = state === "-offline-queue"
        ? (dir === "rtl" ? "arabic-offline-queue" : "french-offline-queue")
        : (dir === "rtl" ? "arabic-rtl" : "french-ltr");
      const story = `observatory-reporting--${storyName}`;
      await page.goto(`http://127.0.0.1:${address.port}/iframe.html?id=${story}&viewMode=story`);
      await page.getByRole("heading", { level: 2 }).waitFor();
      await page.addScriptTag({ content: axe.source.replaceAll("window.axe", "window.foundationAxe") });
      for (const width of [1280, 390]) {
        await page.setViewportSize({ width, height: 900 });
        const violations = await page.evaluate(async () => (await window.foundationAxe.run(document, { rules: { region: { enabled: false } } })).violations.map(({ id, nodes }) => ({ id, targets: nodes.map(node => node.target), summary: nodes.map(node => node.failureSummary) })));
        assert.deepEqual(violations, [], `ReportForm ${dir} ${state || "empty queue"} width=${width} browser axe violations`);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, "report form must fit viewport");
        scans++;
      }
      if (state === "-offline-queue") {
        const queueText = dir === "rtl" ? /مسودة بانتظار المزامنة/ : /brouillon\(s\) en attente de synchronisation/;
        await page.getByText(queueText).waitFor();
      }
      if (dir === "rtl" && state === "") {
        await page.screenshot({ path: "/tmp/wildfire-phase5-report-rtl.png", fullPage: true });
        await page.evaluate(() => {
          Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: () => new Promise(() => undefined) } });
        });
        await page.getByRole("button", { name: "كاميرا ميدانية وبوصلة" }).click();
        await page.getByRole("dialog").waitFor();
        const cameraViolations = await page.evaluate(async () => (await window.foundationAxe.run(document, { rules: { region: { enabled: false } } })).violations.map(({ id, nodes }) => ({ id, targets: nodes.map(node => node.target), summary: nodes.map(node => node.failureSummary) })));
        assert.deepEqual(cameraViolations, [], "ReportForm camera dialog browser axe violations");
        scans++;
      }
      console.log(`PASS ReportForm ${dir} ${state || "empty queue"} (browser axe including contrast)`);
    }
  }
  // Phase 6 screens: guides speech/keyboard surface, real radar scope and
  // keyboard target readout, evacuation map shell, and volunteer fields.
  // These ids are copied from storybook-static/index.json after the build;
  // keep the exact export names in sync with GuidesRadarEvacuation.stories.tsx.
  const phase6Stories = [
    ["safety-guides", "observatory-guides-radar-evacuation-volunteer--safety-guides"],
    ["evacuation-radar", "observatory-guides-radar-evacuation-volunteer--evacuation-radar"],
    ["safe-evacuation", "observatory-guides-radar-evacuation-volunteer--safe-evacuation"],
    ["volunteer", "observatory-guides-radar-evacuation-volunteer--volunteer"],
  ];
  for (const dir of ["rtl", "ltr"]) {
    for (const [screen, baseId] of phase6Stories) {
      const story = `${baseId}-${dir === "rtl" ? "arabic-rtl" : "french-ltr"}`;
      await page.goto(`http://127.0.0.1:${address.port}/iframe.html?id=${story}&viewMode=story`);
      await page.locator("#storybook-root").waitFor();
      if (screen === "evacuation-radar") {
        await page.getByRole("img", { name: dir === "rtl" ? "رادار تكتيكي" : "Radar tactique" }).waitFor();
        await page.locator("button[aria-pressed]").first().waitFor();
      } else if (screen === "safe-evacuation") {
        await page.locator(".leaflet-container").waitFor({ timeout: 15000 });
        await page.getByText(dir === "rtl" ? "مركز أ" : "Centre A").waitFor();
      } else if (screen === "volunteer") {
        // The form's first <input> in DOM order is the hidden honeypot
        // (name="website", tabindex -1), so wait for the first VISIBLE one.
        await page.locator("input:visible").first().waitFor();
      } else {
        await page.getByRole("tab").first().waitFor();
      }
      await page.addScriptTag({ content: axe.source.replaceAll("window.axe", "window.foundationAxe") });
      for (const width of [1280, 390]) {
        await page.setViewportSize({ width, height: 900 });
        const violations = await page.evaluate(async () => (await window.foundationAxe.run(document, { rules: { region: { enabled: false } } })).violations.map(({ id, nodes }) => ({ id, targets: nodes.map(node => node.target), summary: nodes.map(node => node.failureSummary) })));
        assert.deepEqual(violations, [], `Phase 6 ${screen} ${dir} width=${width} browser axe violations`);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `Phase 6 ${screen} must fit mobile viewport`);
        scans++;
        if (screen === "evacuation-radar" && width === 1280) await page.screenshot({ path: `/tmp/wildfire-phase6-radar-${dir}.png`, fullPage: true });
      }
      console.log(`PASS Phase 6 ${screen} ${dir} (browser axe including contrast)`);
    }
  }
  // Phase 7 team join and restored-session surfaces. These ids match the
  // ArabicRTL/FrenchLTR and ArabicActiveSession/FrenchActiveSession exports.
  const teamStories = [
    ["rtl", "observatory-teams--arabic-rtl", false],
    ["ltr", "observatory-teams--french-ltr", false],
    ["rtl", "observatory-teams--arabic-active-session", true],
    ["ltr", "observatory-teams--french-active-session", true],
  ];
  for (const [dir, story, activeSession] of teamStories) {
    await page.goto(`http://127.0.0.1:${address.port}/iframe.html?id=${story}&viewMode=story`);
    if (activeSession) await page.getByText(dir === "rtl" ? "وحدة بجاية" : "Unité Béjaïa").waitFor();
    else await page.getByLabel(dir === "rtl" ? /رمز الفريق/ : /Code d'équipe/).waitFor();
    await page.addScriptTag({ content: axe.source.replaceAll("window.axe", "window.foundationAxe") });
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 900 });
      const violations = await page.evaluate(async () => (await window.foundationAxe.run(document, { rules: { region: { enabled: false } } })).violations.map(({ id, nodes }) => ({ id, targets: nodes.map(node => node.target), summary: nodes.map(node => node.failureSummary) })));
      assert.deepEqual(violations, [], `TeamPanel ${dir} ${activeSession ? "session" : "join"} width=${width} browser axe violations`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, "team panel must fit viewport");
      scans++;
    }
    console.log(`PASS TeamPanel ${dir} ${activeSession ? "session" : "join"} (browser axe including contrast)`);
  }
  // Phase 8: ids match ArabicLocked/FrenchLocked/ArabicUnlocked/FrenchUnlocked.
  // Verify them against the generated manifest before navigating, to fail fast.
  for (const dir of ["rtl", "ltr"]) {
    for (const unlocked of [false, true]) {
      const story = `observatory-central-command--${dir === "rtl" ? "arabic" : "french"}-${unlocked ? "unlocked" : "locked"}`;
      assert(storyIndex.entries[story], `Missing Phase 8 story: ${story}`);
      await page.goto(`http://127.0.0.1:${address.port}/iframe.html?id=${story}&viewMode=story`);
      await page.locator("#storybook-root main").waitFor();
      if (unlocked) {
        await page.getByText("SUPER ADMIN", { exact: true }).waitFor();
        await page.getByText(dir === "rtl" ? "وحدة بجاية" : "Unité Béjaïa", { exact: true }).waitFor();
        await page.locator(".leaflet-container").waitFor();
      } else {
        const password = page.getByLabel(dir === "rtl" ? "كلمة السر" : "Mot de passe", { exact: true });
        await password.waitFor();
        assert.equal(await password.inputValue(), "", "lock story carries no password");
        assert.equal(await page.getByText("SUPER ADMIN", { exact: true }).count(), 0);
      }
      await page.addScriptTag({ content: axe.source.replaceAll("window.axe", "window.foundationAxe") });
      const audit = async state => {
        const violations = await page.evaluate(async () => (await window.foundationAxe.run(document)).violations.map(({ id, nodes }) => ({ id, targets: nodes.map(node => node.target), summary: nodes.map(node => node.failureSummary) })));
        assert.deepEqual(violations, [], `Phase 8 ${story} ${state}`);
        scans++;
      };
      for (const width of [1280, 390]) {
        await page.setViewportSize({ width, height: 900 });
        await audit(`width=${width}`);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `Phase 8 ${story} width=${width} fits viewport`);
        if (unlocked) {
          const resolve = page.getByRole("button", { name: dir === "rtl" ? "تم الإنقاذ" : "Sauvé", exact: true });
          await resolve.hover();
          await audit(`resolve hover width=${width}`);
          await resolve.click();
          const dialog = page.getByRole("dialog", { name: dir === "rtl" ? "تأكيد الإثبات" : "Confirmer le sauvetage" });
          await dialog.waitFor();
          await audit(`resolve dialog width=${width}`);
          for (let index = 0; index < 4; index++) {
            await page.keyboard.press("Tab");
            assert.equal(await dialog.evaluate(element => element.contains(document.activeElement)), true, "resolve dialog traps focus");
          }
          await page.keyboard.press("Escape");
          await dialog.waitFor({ state: "detached" });
          await resolve.waitFor();
          const handle = await resolve.elementHandle();
          await page.waitForFunction(element => element === document.activeElement, handle);
        }
        await page.screenshot({ path: `/tmp/wildfire-phase8-${dir}-${unlocked ? "unlocked" : "locked"}-${width}.png`, fullPage: true });
      }
      console.log(`PASS Phase 8 ${story} (browser axe including contrast)`);
    }
  }
  }
  // Phase 9: match every exported story id against the built manifest first.
  const managementStates = ["login", "admin", "roster-locked", "roster", "roster-reader", "staff", "badges", "zones", "audit"];
  for (const dir of ["rtl", "ltr"]) {
    for (const state of managementStates) {
      const story = `observatory-management--${dir === "rtl" ? "arabic" : "french"}-${state}`;
      assert(storyIndex.entries[story], `Missing Phase 9 story: ${story}`);
      await page.goto(`http://127.0.0.1:${address.port}/iframe.html?id=${story}&viewMode=story`);
      await page.locator("#storybook-root main").waitFor({ state: "visible" });
      if (state === "login") {
        await page.locator('#admin-auth-card input[type="password"]:visible').waitFor();
        for (const input of await page.locator('input[type="password"]:visible').all()) assert.equal(await input.inputValue(), "", "no story passwords");
      }
      if (state === "admin") await page.getByText(dir === "rtl" ? "إجمالي البلاغات" : "Total signalements", { exact: true }).waitFor();
      if (state === "roster" || state === "roster-reader") await page.getByText("منصب", { exact: true }).waitFor();
      if (state === "staff") await page.getByText("AG-16", { exact: true }).waitFor();
      if (state === "badges") await page.getByText("VOL-001", { exact: true }).waitFor();
      if (state === "zones") await page.getByText(dir === "rtl" ? "مركز أ" : "Centre A", { exact: true }).waitFor();
      if (state === "roster-locked") await page.getByText(dir === "rtl" ? "جدول مناوبة الوحدة" : "Tableau de Garde", { exact: true }).waitFor();
      if (state === "audit") await page.getByText(dir === "rtl" ? "لا توجد إجراءات مسجلة بعد." : "Aucune action enregistrée pour l'instant.", { exact: true }).waitFor();
      await page.addScriptTag({ content: axe.source.replaceAll("window.axe", "window.foundationAxe") });
      const audit = async label => {
        const violations = await page.evaluate(async () => (await window.foundationAxe.run(document)).violations.map(({ id, nodes }) => ({ id, targets: nodes.map(node => node.target), summary: nodes.map(node => node.failureSummary) })));
        assert.deepEqual(violations, [], `Phase 9 ${story} ${label}`);
        scans++;
      };
      for (const width of [1280, 390]) {
        await page.setViewportSize({ width, height: 900 });
        await audit(`width=${width}`);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `Phase 9 ${story} width=${width} fits viewport`);
        if (["admin", "roster", "zones"].includes(state)) {
          const title = state === "admin" ? "Delete Report Permanently" : state === "roster" ? (dir === "rtl" ? "إزالة المنصب" : "Retirer le poste") : (dir === "rtl" ? "حذف المركز" : "Supprimer le centre");
          const trigger = page.getByTitle(title, { exact: true }).first();
          await trigger.click();
          const dialog = page.getByRole("dialog");
          await dialog.waitFor({ state: "visible" });
          await audit(`dialog width=${width}`);
          for (let index = 0; index < 4; index++) {
            await page.keyboard.press("Tab");
            assert.equal(await dialog.evaluate(element => element.contains(document.activeElement)), true, "management dialog traps focus");
          }
          await page.keyboard.press("Escape");
          await dialog.waitFor({ state: "detached" });
          await trigger.waitFor({ state: "visible" });
          const handle = await trigger.elementHandle();
          await page.waitForFunction(element => element === document.activeElement, handle);
        }
        await page.screenshot({ path: `/tmp/wildfire-phase9-${dir}-${state}-${width}.png`, fullPage: true });
      }
      console.log(`PASS Phase 9 ${story} (browser axe including contrast)`);
    }
  }
  assert.deepEqual(runtimeErrors, [], "Storybook runtime errors");
  console.log(`${scans} browser axe scans passed; screenshots saved under /tmp/wildfire-phase*.png`);
} finally {
  await browser?.close();
  await new Promise(resolveClosed => server.close(resolveClosed));
}
