import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { Button } from "../../src/components/ui/Button";
import { Dialog } from "../../src/components/ui/Dialog";
import { PrimitiveExample } from "../../src/components/ui/PrimitiveExamples";
import { Input } from "../../src/components/ui/Input";
import { ToastStackAdapter, useToasts } from "../../src/components/ui/Toast";
import { cn } from "../../src/lib/cn";

afterEach(() => { cleanup(); vi.useRealTimers(); });
describe("foundation behavior", () => {
  it("merges conflicting utilities", () => { expect(cn("p-2", false, { "p-4": true })).toBe("p-4"); });
  it("loading buttons cannot activate and keep their accessible name", () => { const click = vi.fn(); render(<Button loading onClick={click}>Confirmer</Button>); fireEvent.click(screen.getByRole("button")); expect(click).not.toHaveBeenCalled(); expect(screen.getByRole("button")).toHaveAttribute("aria-busy", "true"); expect(screen.getByRole("button")).toHaveAccessibleName("Confirmer"); });
  it("associates descriptions and validation errors", () => { render(<Input label="Nom" description="Identité" error="Requis" />); const input = screen.getByRole("textbox", { name: "Nom" }); expect(input).toHaveAccessibleDescription("Identité Requis"); expect(input).toHaveAttribute("aria-invalid", "true"); });
  for (const dir of ["rtl", "ltr"] as const) {
    it(`opens, traps focus, escapes and restores dialog focus (${dir})`, async () => {
      render(<PrimitiveExample name="Dialog" dir={dir} />);
      const trigger = screen.getByRole("button"); trigger.focus(); fireEvent.click(trigger);
      const dialog = await screen.findByRole("dialog");
      expect(dialog).toHaveAttribute("dir", dir);
      await waitFor(() => expect(screen.getByRole("textbox")).toHaveFocus());
      const buttons = dialog.querySelectorAll("button"); const last = buttons[buttons.length - 1]; last.focus();
      fireEvent.keyDown(last, { key: "Tab" }); expect(screen.getByRole("textbox")).toHaveFocus();
      fireEvent.keyDown(screen.getByRole("textbox"), { key: "Tab", shiftKey: true }); expect(last).toHaveFocus();
      fireEvent.keyDown(dialog, { key: "Escape" });
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      await waitFor(() => expect(trigger).toHaveFocus());
    });
    it(`uses direction-aware arrow keys in tabs (${dir})`, async () => {
      render(<PrimitiveExample name="Tabs" dir={dir} />);
      const tabs = screen.getAllByRole("tab"); act(() => tabs[0].focus());
      fireEvent.keyDown(tabs[0], { key: dir === "rtl" ? "ArrowLeft" : "ArrowRight" });
      await waitFor(() => expect(tabs[1]).toHaveFocus());
      expect(tabs[1]).toHaveAttribute("aria-selected", "true");
      expect(screen.getByRole("tabpanel")).toHaveTextContent(tabs[1].textContent ?? "");
    });
  }
  it("supports Escape suppression and programmatic focus restoration", async () => {
    function Example() { const [open, setOpen] = useState(false); return <><Button onClick={() => setOpen(true)}>Open</Button><Dialog title="Details" description="Description" closeLabel="Close" open={open} onOpenChange={setOpen} suppressEscape><Input label="Name" /></Dialog></>; }
    render(<Example />); const trigger = screen.getByRole("button"); trigger.focus(); fireEvent.click(trigger);
    const dialog = screen.getByRole("dialog"); await waitFor(() => expect(screen.getByRole("textbox")).toHaveFocus());
    fireEvent.keyDown(dialog, { key: "Escape" }); expect(dialog).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close" })); await waitFor(() => expect(trigger).toHaveFocus());
  });
  it("keeps the exact legacy toast API, limits, duration and mounted live region", () => {
    vi.useFakeTimers(); const { result } = renderHook(() => useToasts());
    const { rerender } = render(<ToastStackAdapter toasts={[]} />); const region = screen.getByRole("status");
    act(() => { result.current.push("one"); result.current.push("two", "warning"); result.current.push("three", "error"); result.current.push("four"); });
    expect(result.current.toasts.map(t => t.message)).toEqual(["two", "three", "four"]);
    rerender(<ToastStackAdapter toasts={result.current.toasts} />); expect(screen.getByRole("status")).toBe(region); expect(region).toHaveAttribute("aria-live", "polite");
    const id = result.current.toasts[0].id; act(() => result.current.dismiss(id)); expect(result.current.toasts).toHaveLength(2);
    act(() => vi.advanceTimersByTime(3999)); expect(result.current.toasts).toHaveLength(2);
    act(() => vi.advanceTimersByTime(1)); expect(result.current.toasts).toEqual([]);
    rerender(<ToastStackAdapter toasts={[]} />); expect(screen.getByRole("status")).toBe(region); expect(region).toBeEmptyDOMElement();
  });
  it("retains custom toast duration and default success type", () => { vi.useFakeTimers(); const { result } = renderHook(() => useToasts(100)); act(() => { result.current.push("OK"); }); expect(result.current.toasts[0].type).toBe("success"); act(() => vi.advanceTimersByTime(100)); expect(result.current.toasts).toEqual([]); });
});
