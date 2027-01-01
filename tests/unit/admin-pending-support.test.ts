// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePendingSupport } from "@/components/admin/use-pending-support";

describe("consultas pendientes en el shell", () => {
  const fetchCount = vi.fn();
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", fetchCount);
    fetchCount.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  it("comparte la lectura durante la navegación y actualiza solo al estar visible", async () => {
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
    fetchCount
      .mockResolvedValueOnce(Response.json({ count: 1 }))
      .mockResolvedValueOnce(Response.json({ count: 0 }));
    const panel = renderHook(() => usePendingSupport("operador"));
    await act(async () => {});
    expect(panel.result.current).toBe(1);
    panel.rerender();
    await act(async () => document.dispatchEvent(new Event("visibilitychange")));
    expect(fetchCount).toHaveBeenCalledTimes(1);
    hidden.mockReturnValue(true);
    await act(async () => vi.advanceTimersByTime(61_000));
    expect(fetchCount).toHaveBeenCalledTimes(1);
    hidden.mockReturnValue(false);
    await act(async () => document.dispatchEvent(new Event("visibilitychange")));
    expect(panel.result.current).toBe(0);
    panel.unmount();
  });
  it("distingue un fallo de cero y no consulta sin permiso", async () => {
    fetchCount
      .mockResolvedValueOnce(Response.json({ count: 9 }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }));
    const initialProps: { actor: string | null } = { actor: null };
    const panel = renderHook(({ actor }: { actor: string | null }) => usePendingSupport(actor), {
      initialProps,
    });
    expect(fetchCount).not.toHaveBeenCalled();
    panel.rerender({ actor: "soporte" });
    await act(async () => {});
    expect(panel.result.current).toBe(9);
    await act(async () => window.dispatchEvent(new Event("gp:inquiry-status-changed")));
    expect(panel.result.current).toBeNull();
    panel.rerender({ actor: null });
    expect(panel.result.current).toBeUndefined();
    panel.unmount();
  });
});
