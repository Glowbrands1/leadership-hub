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

afterEach(() => {
  cleanup();
  resetPersistentState();
});
