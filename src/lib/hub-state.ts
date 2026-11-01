"use client";

import { ISSUES, MEASURABLES, PAST_MEETINGS, ROCKS, SCORECARD_WEEKS, TODOS } from "./data/l10";
import { LEASES } from "./data/leases";
import { LOCATIONS } from "./data/locations";
import { ORG_ROLES } from "./data/org";
import { BUSINESS_PLAN } from "./data/plan";
import { usePersistentState } from "./store";
import type { HvacUnit } from "./types";

// Each hook is shared across pages (e.g. Home counts L10 items per location,
// Business Plan and L10 edit the same rocks).
export const useTodos = () => usePersistentState("todos", TODOS);
export const useIssues = () => usePersistentState("issues", ISSUES);
export const useRocks = () => usePersistentState("rocks", ROCKS);
export const useMeasurables = () => usePersistentState("measurables", MEASURABLES);
export const useScorecardWeeks = () => usePersistentState("scorecard-weeks", SCORECARD_WEEKS);
export const usePastMeetings = () => usePersistentState("past-meetings", PAST_MEETINGS);
export const useBusinessPlan = () => usePersistentState("business-plan", BUSINESS_PLAN);
export const useOrgRoles = () => usePersistentState("org-roles", ORG_ROLES);
export const useLeases = () => usePersistentState("leases", LEASES);

const DEFAULT_HVAC: Record<string, HvacUnit[]> = Object.fromEntries(LOCATIONS.map((l) => [l.id, l.hvac]));
export const useHvacUnits = () => usePersistentState("hvac", DEFAULT_HVAC);
