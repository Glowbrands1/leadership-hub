export interface OrgNode {
  title: string;
  name?: string;
  responsibilities?: string[];
  children?: OrgNode[];
}

// Sourced from the JB Associates org chart images (07/2026).
export const ORG_CHART: OrgNode = {
  title: "CEO / Visionary",
  name: "Curt Bowen",
  responsibilities: [
    "Strategic Dev",
    "Legal Management",
    "Brand Management",
    "Big relationships",
    "Big Problem Solving",
  ],
  children: [
    {
      title: "Executive Vice President",
      name: "Marissa Lempka",
      responsibilities: [
        "LMA",
        "HR",
        "Project Management",
        "Benefits Management",
        "System Analysis",
        "Policy Management",
        "Recruiting new Team Members",
        "Accounting / Bookkeeping",
      ],
      children: [
        { title: "Human Resources", name: "Colene Schildt" },
        {
          title: "Payroll & Benefits Coordinator",
          name: "Sally Sawyer",
          children: [{ title: "Open Seat" }],
        },
        { title: "Office Accountant", name: "Tiffany Adkins" },
        {
          title: "Maintenance Manager",
          name: "Cory Frasier",
          responsibilities: [
            "Equipment/Facility Repairs",
            "Parts Ordering & Managing",
            "Field Education w/ Equipment",
            "Minor IT support",
          ],
          children: [
            { title: "Maintenance Technician", name: "Jon Baumgartner" },
            { title: "Maintenance Technician", name: "Caden Bowen" },
            { title: "Maintenance Technician", name: "Open Seat" },
          ],
        },
        { title: "QA and Field Support", name: "DJ Wade" },
        { title: "Accounting Assistant", name: "Kim Keller" },
      ],
    },
    {
      title: "Chief Financial Operator",
      name: "Curt Bowen",
      responsibilities: [
        "LMA",
        "Tax Management",
        "Expense Management",
        "Bank Management",
        "Projections",
        "A/P",
        "Billing and A/R",
      ],
    },
    {
      title: "STC RDO",
      name: "Madeline Patterson",
      responsibilities: [
        "LMA",
        "Region Sales Goal Setting",
        "Sales Processes and Goals",
        "Bench Planning",
        "Loss Prevention/Salon Audits",
        "Brand Consistency",
        "Customer Service",
      ],
      children: [
        {
          title: "STC DM — NE",
          name: "Sarah Cotton",
          children: [
            { title: "SD — Omaha Pacific" },
            { title: "SD — Omaha Center" },
            { title: "SD — MO St. Joe" },
            { title: "SD — Lincoln 27th" },
            { title: "SD — Lincoln O St" },
          ],
        },
        {
          title: "STC DMIT — NE",
          name: "Rachael Dugan",
          children: [
            { title: "SD — Omaha Maple" },
            { title: "SD — Lincoln PL" },
            { title: "SD — Kearney" },
            { title: "SD — Grand Island" },
            { title: "SD — Manhattan" },
          ],
        },
        { title: "STC DM — KC/KS", name: "Open Seat" },
        {
          title: "STC DM — KC/KS",
          name: "Madeline Patterson",
          children: [
            { title: "SD — MO KC Liberty" },
            { title: "SD — KS Shawnee" },
            { title: "SD — KC Wornall" },
          ],
        },
      ],
    },
    {
      title: "BCS RDO",
      name: "Open Seat",
      responsibilities: [
        "LMA",
        "Region Sales Goal Setting",
        "Site Processes and Goals",
        "Bench Planning",
        "Production Management",
        "Store Audits",
        "Brand Consistency",
        "Customer Service",
      ],
      children: [
        {
          title: "BCS DM",
          name: "Crystal Robinson",
          children: [
            { title: "BCS GM — SD Sioux Falls" },
            { title: "BCS GM — SD Sioux Falls Dandy" },
            { title: "BCS GM — Lee's Summit" },
          ],
        },
        {
          title: "BCS DM",
          name: "Amber Krueger",
          children: [
            { title: "BCS GM — Grand Island" },
            { title: "BCS GM — Kearney" },
            { title: "BCS GM — Omaha Dodge" },
            { title: "BCS GM — Bellevue" },
          ],
        },
      ],
    },
    {
      title: "Marketing Manager",
      name: "Open Seat",
      responsibilities: [
        "LMA",
        "Develop, execute, and manage marketing plans",
        "GO Marketing Management",
        "Communication of results",
        "Market Check-Ins",
        "Organize Local marketing",
        "Impact, monitor and manage brand and store consistency",
      ],
      children: [
        {
          title: "Marketing — Global",
          name: "Brittany Vick",
          responsibilities: [
            "LMA",
            "Schedules/Creates/Implements strategies and events",
            "Evaluates marketing results",
            "Strategy w/ leadership",
            "Goal Setting",
            "Monitors budgets and Invoices",
            "Create & distributes promo guide prior to 1st of month",
            "Reporting Marketing Statistics",
          ],
        },
      ],
    },
  ],
};
