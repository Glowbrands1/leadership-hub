import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";
import { resetPersistentState } from "@/lib/store";

vi.mock("next/navigation", () => {
  const params = new URLSearchParams();
  return {
    usePathname: () => "/",
    useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
    useSearchParams: () => params,
  };
});

// jsdom has no canvas, so the confetti animation would throw once it starts.
vi.mock("canvas-confetti", () => ({ default: vi.fn() }));

afterEach(() => {
  cleanup();
  resetPersistentState();
});
