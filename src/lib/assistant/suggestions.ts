/** Three suggested prompts per route: a mix of "our data" and "thought partner". */
export const SUGGESTIONS: Record<string, string[]> = {
  "/": [
    "How are sales tracking month to date, and which salons are behind?",
    "What should leadership focus on in Q4, and what are we likely to miss?",
    "Which salons need attention first, and why?",
  ],
  "/l10": [
    "Which scorecard measurables were off track in the last four weeks?",
    "Help me run a sharper IDS on our top issue.",
    "Which rocks are at risk, and how would you recover them?",
  ],
  "/business-plan": [
    "Does our 1-year plan connect to the 3-year picture?",
    "Pressure-test our 10-year target of 25 salons.",
    "What would a stronger guarantee look like for our niche?",
  ],
  "/org-chart": [
    "Which seats are open, and what's the risk?",
    "Is our span of control healthy as we grow to 12 salons?",
    "How do multi-unit operators usually structure district managers?",
  ],
  "/salon": [
    "What's the HVAC status for this salon?",
    "Summarize this salon's team and lease at a glance.",
    "What's the best way to prepare a tanning salon for winter?",
  ],
  "/leases/stc": [
    "Which Sun Tan City leases have a notice deadline in the next 6 months?",
    "Which STC salons have no renewal option left?",
    "Who pays for HVAC replacement across the STC leases?",
  ],
  "/leases": [
    "Which BCS leases need action first, and why?",
    "Analyze our weakest lease terms and what to ask for at renewal.",
    "Compare rent per square foot and option increases across the BCS stores.",
  ],
  "/financials": [
    "Which salons are up or down vs last year on the comp report?",
    "Why might labor % be creeping up, and what levers do we have?",
    "How do specialty retail peers usually benchmark labor?",
  ],
};

export function suggestionsFor(pathname: string): string[] {
  const key = Object.keys(SUGGESTIONS)
    .filter((k) => (k === "/" ? pathname === "/" : pathname === k || pathname.startsWith(`${k}/`)))
    .sort((a, b) => b.length - a.length)[0];
  return SUGGESTIONS[key ?? "/"];
}
