import type { Location } from "../types";

// Fictitious locations, addresses and people — mock data for the preview only.
export const LOCATIONS: Location[] = [
  {
    id: "omaha-west",
    name: "Omaha West",
    region: "NE",
    address: "1200 Example Pkwy, Omaha, NE",
    squareFeet: 2850,
    tanningRooms: 6,
    spaSuites: 2,
    director: "Maya Thompson",
    hvac: [
      { id: "omaha-west-rtu1", label: "RTU 1", lastService: "2026-08-14", intervalDays: 180 },
      { id: "omaha-west-rtu2", label: "RTU 2", lastService: "2026-07-02", intervalDays: 180 },
    ],
    team: [
      { name: "Maya Thompson", role: "Salon Director", since: "2022-03-01" },
      { name: "Chris Alvarez", role: "Assistant Salon Director", since: "2024-06-10" },
      { name: "Jordan Lee", role: "Glow Specialist", since: "2025-01-15" },
      { name: "Priya Shah", role: "Glow Specialist", since: "2025-09-02" },
    ],
    documents: [
      { name: "Certificate of occupancy", category: "Permit", updated: "2022-02-18" },
      { name: "Fire inspection 2026", category: "Inspection", updated: "2026-03-09" },
      { name: "Property insurance binder", category: "Insurance", updated: "2026-01-05" },
    ],
  },
  {
    id: "lincoln-south",
    name: "Lincoln South",
    region: "NE",
    address: "48 Sample Ave, Lincoln, NE",
    squareFeet: 2400,
    tanningRooms: 5,
    spaSuites: 1,
    director: "Ethan Brooks",
    hvac: [
      { id: "lincoln-south-rtu1", label: "RTU 1", lastService: "2026-05-11", intervalDays: 180 },
      { id: "lincoln-south-rtu2", label: "RTU 2", lastService: "2026-09-20", intervalDays: 180 },
    ],
    team: [
      { name: "Ethan Brooks", role: "Salon Director", since: "2023-05-22" },
      { name: "Sam Ortiz", role: "Glow Specialist", since: "2024-11-04" },
      { name: "Taylor Kim", role: "Glow Specialist", since: "2026-02-12" },
    ],
    documents: [
      { name: "Certificate of occupancy", category: "Permit", updated: "2021-08-30" },
      { name: "Tanning bed service log", category: "Equipment", updated: "2026-09-28" },
    ],
  },
  {
    id: "overland-park",
    name: "Overland Park",
    region: "KS",
    address: "7300 Placeholder Blvd, Overland Park, KS",
    squareFeet: 3100,
    tanningRooms: 6,
    spaSuites: 3,
    director: "Olivia Grant",
    hvac: [
      { id: "overland-park-rtu1", label: "RTU 1", lastService: "2026-08-01", intervalDays: 180 },
      { id: "overland-park-rtu2", label: "RTU 2", lastService: "2026-05-05", intervalDays: 180 },
      { id: "overland-park-rtu3", label: "RTU 3", lastService: "2026-03-30", intervalDays: 180 },
    ],
    team: [
      { name: "Olivia Grant", role: "Salon Director", since: "2021-10-04" },
      { name: "Noah Patel", role: "Assistant Salon Director", since: "2023-07-17" },
      { name: "Ava Nguyen", role: "Spa Lead", since: "2024-04-01" },
      { name: "Liam Carter", role: "Glow Specialist", since: "2025-05-19" },
    ],
    documents: [
      { name: "Certificate of occupancy", category: "Permit", updated: "2021-09-12" },
      { name: "Health department inspection", category: "Inspection", updated: "2026-06-02" },
      { name: "Floorplan rev C", category: "Floorplan", updated: "2025-11-20" },
    ],
  },
  {
    id: "wichita-east",
    name: "Wichita East",
    region: "KS",
    address: "990 Demo St, Wichita, KS",
    squareFeet: 2600,
    tanningRooms: 5,
    spaSuites: 2,
    director: "Grace Miller",
    hvac: [
      { id: "wichita-east-rtu1", label: "RTU 1", lastService: "2026-09-08", intervalDays: 180 },
      { id: "wichita-east-rtu2", label: "RTU 2", lastService: "2026-08-26", intervalDays: 180 },
    ],
    team: [
      { name: "Grace Miller", role: "Salon Director", since: "2024-01-08" },
      { name: "Diego Ramos", role: "Glow Specialist", since: "2025-03-03" },
      { name: "Hannah Scott", role: "Glow Specialist", since: "2025-10-27" },
    ],
    documents: [
      { name: "Certificate of occupancy", category: "Permit", updated: "2023-12-01" },
      { name: "Liability insurance", category: "Insurance", updated: "2026-01-05" },
    ],
  },
  {
    id: "kc-plaza",
    name: "Kansas City Plaza",
    region: "MO",
    address: "415 Mockingbird Ln, Kansas City, MO",
    squareFeet: 3300,
    tanningRooms: 7,
    spaSuites: 3,
    director: "Isabella Reed",
    hvac: [
      { id: "kc-plaza-rtu1", label: "RTU 1", lastService: "2026-06-05", intervalDays: 180 },
      { id: "kc-plaza-rtu2", label: "RTU 2", lastService: "2026-09-29", intervalDays: 180 },
    ],
    team: [
      { name: "Isabella Reed", role: "Salon Director", since: "2020-06-15" },
      { name: "Marcus Hill", role: "Assistant Salon Director", since: "2023-02-27" },
      { name: "Zoe Bennett", role: "Spa Lead", since: "2024-08-12" },
      { name: "Owen Price", role: "Glow Specialist", since: "2026-04-06" },
    ],
    documents: [
      { name: "Certificate of occupancy", category: "Permit", updated: "2020-05-20" },
      { name: "Fire inspection 2026", category: "Inspection", updated: "2026-04-14" },
      { name: "Floorplan rev B", category: "Floorplan", updated: "2024-09-03" },
    ],
  },
  {
    id: "springfield",
    name: "Springfield",
    region: "MO",
    address: "62 Sandbox Rd, Springfield, MO",
    squareFeet: 2300,
    tanningRooms: 4,
    spaSuites: 1,
    director: "Lucas Ward",
    hvac: [{ id: "springfield-rtu1", label: "RTU 1", lastService: "2026-07-21", intervalDays: 180 }],
    team: [
      { name: "Lucas Ward", role: "Salon Director in Training", since: "2026-06-01" },
      { name: "Emma Fisher", role: "Glow Specialist", since: "2025-12-08" },
    ],
    documents: [{ name: "Certificate of occupancy", category: "Permit", updated: "2025-04-11" }],
  },
];

export function getLocation(id: string | null | undefined): Location | undefined {
  return LOCATIONS.find((l) => l.id === id);
}
