import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { KeyPerson } from "@/lib/tracker/v2";
import { FlywheelDonut, NineBoxChart, TeamAssessmentChart, initialsOf, segmentColors, segmentText } from "./charts";

// Synthetic people on the 1-10 scale (decimals allowed).
const person = (id: string, name: string, over: Partial<KeyPerson>): KeyPerson => ({ id, name, cv: null, perf: null, pot: null, ra: null, note: "", ...over });

describe("reference charts", () => {
  it("initials from the first two words", () => {
    expect(initialsOf("Pat Example")).toBe("PE");
    expect(initialsOf("  sam  q sample ")).toBe("SQ");
    expect(initialsOf("Alex")).toBe("A");
  });

  it("team assessment: one dot per person with core values AND role accountability; same point spread 22px apart; a tooltip with the numbers", () => {
    const { container } = render(
      <TeamAssessmentChart
        people={[person("a", "Pat Example", { cv: 8.5, ra: 8 }), person("b", "Sam Sample", { cv: 6, ra: 5 }), person("c", "Alex Example", { cv: 6, ra: 5 }), person("d", "No Score", { cv: 7 })]}
      />,
    );
    const dots = screen.getAllByTestId("assessment-dot");
    expect(dots).toHaveLength(3);
    expect(dots[0].querySelector("title")?.textContent).toBe("Pat Example - core values 8.5 / role accountability 8");
    const xs = dots.slice(1).map((d) => Number(d.querySelector("circle")!.getAttribute("cx")));
    expect(Math.abs(xs[1] - xs[0])).toBeCloseTo(22, 5);
    expect(container.textContent).toContain("A · right people, right seats");
    expect(container.textContent).toContain("Law of the lid");
  });

  it("nine-box: nine cells (high/high green, middle amber, low/low pink), dots at performance and potential", () => {
    render(<NineBoxChart people={[person("a", "Pat Example", { perf: 8, pot: 9 }), person("b", "Sam Sample", { perf: 2, pot: null })]} />);
    const cells = screen.getAllByTestId("nine-box-cell");
    expect(cells).toHaveLength(9);
    // Cell order: performance column i, potential row j (low to high).
    expect(cells[0].getAttribute("fill")).toBe("#f3d4d4"); // low / low
    expect(cells[4].getAttribute("fill")).toBe("#f6e7a8"); // middle
    expect(cells[8].getAttribute("fill")).toBe("#cfe7d3"); // high / high
    const dots = screen.getAllByTestId("potential-dot");
    expect(dots).toHaveLength(1);
    expect(dots[0].querySelector("title")?.textContent).toBe("Pat Example - performance 8 / potential 9");
  });

  it("flywheel: N numbered segments with the brand in the middle; readable numbers on each colour", () => {
    const { container } = render(<FlywheelDonut stages={4} brand="Example Brand" brandIndex={0} />);
    expect(container.querySelectorAll("path")).toHaveLength(4);
    expect([...container.querySelectorAll("text")].map((t) => t.textContent)).toEqual(["1", "2", "3", "4", "Example Brand"]);
    expect(segmentColors(3, 1)).not.toEqual(segmentColors(3, 0)); // a different set per brand
    expect(segmentText("#0a0a0a")).toBe("#ffffff");
    expect(segmentText("#d9b93e")).toBe("#0a0a0a");
  });
});
