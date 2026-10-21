export interface BusinessPlan {
  year: string;
  coreValues: [string, string, string];
  purpose: string;
  niche: string;
  tenYearTarget: string;
  targetSetOn: string;
  targetMarket: string;
  uniques: [string, string, string];
  provenProcess: string;
  guarantee: string;
  threeYearRevenue: string;
  threeYearLocations: string;
  threeYearPicture: string;
  oneYearRevenue: string;
  oneYearGoals: [string, string, string];
}

export const BUSINESS_PLAN: BusinessPlan = {
  year: "2026",
  coreValues: ["Guests first, every visit", "Own the outcome", "Grow people, grow salons"],
  purpose: "Help every guest leave feeling confident and cared for.",
  niche: "Premium sunless and UV tanning with spa services in the Midwest.",
  tenYearTarget: "25 salons",
  targetSetOn: "2024-01-15",
  targetMarket: "Adults 22–45 within 15 minutes of a salon who value self-care routines.",
  uniques: ["Membership flexibility", "Certified glow specialists", "Spotless rooms"],
  provenProcess: "Consult → Personalize → Glow → Follow up",
  guarantee: "Love your glow or your next session is on us.",
  threeYearRevenue: "$12.5M",
  threeYearLocations: "12",
  threeYearPicture: "Three districts with a trained Salon Director bench and 40% of revenue from memberships.",
  oneYearRevenue: "$9.2M",
  oneYearGoals: ["Open Springfield at full schedule", "Grow memberships 15%", "Keep COGS at or under target"],
};
