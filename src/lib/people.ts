import { ORG_ROLES } from "./data/org";

/** Leadership team members who own L10 items (levels 1–2 of the org chart). */
export const LEADERSHIP_TEAM: string[] = [...new Set(ORG_ROLES.filter((r) => r.level <= 2 && r.name).map((r) => r.name!))];
