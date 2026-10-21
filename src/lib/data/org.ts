import type { OrgRole } from "../types";

export const ORG_ROLES: OrgRole[] = [
  { id: "o-1", name: "Jamie Brooks", title: "Leadership team", level: 1, region: null },
  { id: "o-2", name: "Andre Coleman", title: "Regional Director of Operations", level: 2, region: null },
  { id: "o-3", name: "Rachel Stone", title: "Marketing", level: 2, region: null },
  { id: "o-4", name: "Dana Whitfield", title: "Finance", level: 2, region: null },
  { id: "o-5", name: "Kelsey Morgan", title: "People and Training", level: 2, region: null },
  { id: "o-6", name: "Nate Fischer", title: "District Manager · NE", level: 3, region: "NE" },
  { id: "o-7", name: "Brianna Cole", title: "District Manager · KS", level: 3, region: "KS" },
  { id: "o-8", name: "Victor Huang", title: "District Manager · MO", level: 3, region: "MO" },
  { id: "o-9", name: "Tessa Young", title: "Traveling Salon Director", level: 3, region: null },
  { id: "o-10", name: "Maya Thompson", title: "Salon Director · Omaha West", level: 4, region: "NE" },
  { id: "o-11", name: "Olivia Grant", title: "Salon Director · Overland Park", level: 4, region: "KS" },
  { id: "o-12", name: "Isabella Reed", title: "Salon Director · Kansas City Plaza", level: 4, region: "MO" },
  { id: "o-13", name: "Lucas Ward", title: "Salon Director in Training", level: 4, region: "MO" },
  { id: "o-14", name: "Chris Alvarez", title: "Assistant Salon Director", level: 5, region: "NE", structural: true },
  { id: "o-15", name: "Noah Patel", title: "Assistant Salon Director", level: 5, region: "KS", structural: true },
  { id: "o-16", name: null, title: "Assistant Salon Director", level: 5, region: "MO", structural: true },
];
