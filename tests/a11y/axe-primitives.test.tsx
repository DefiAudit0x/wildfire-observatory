import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import axe from "axe-core";
import { PrimitiveExample, primitiveNames } from "../../src/components/ui/PrimitiveExamples";

// jsdom has no layout/canvas: contrast must be checked in the real browser
// (Storybook addon-a11y). Region containment belongs to screen-level audits,
// not standalone portal-based primitives that live outside a page landmark.
export async function checkPrimitiveA11y(root: HTMLElement) {
  return axe.run(root, { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } });
}
beforeEach(() => {
  // jsdom lacks layout observers. This shim only supplies Radix's lifecycle;
  // positioned geometry and contrast are exercised by browser smoke checks.
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); document.documentElement.removeAttribute("dir"); document.documentElement.lang = "en"; });
describe.each(["rtl", "ltr"] as const)("foundation axe (%s)", (dir) => {
  it.each(primitiveNames)("%s has no detectable axe violations", async name => {
    document.documentElement.lang = dir === "rtl" ? "ar" : "fr";
    document.documentElement.dir = dir;
    render(<main dir={dir}><PrimitiveExample name={name} dir={dir} openOverlays /></main>);
    const result = await checkPrimitiveA11y(document.body);
    expect(result.violations.map(({ id, nodes }) => ({ id, targets: nodes.map(node => node.target) }))).toEqual([]);
  });
});
