/**
 * The BCS Lease Book: the seven Buff City Soap leases, abstracted from the lease documents on file (see
 * lease-book.json). Read by the Leases page's "BCS Lease Book" tab and by the Leadership Assistant's getLeaseBook tool.
 * Two leases (Empire, Kearney) have confidentiality clauses: keep this internal.
 */
import BOOK_JSON from "./lease-book.json";

export type Rating = "s" | "f" | "w";

export interface BookOption {
  s: string;
  e: string;
  psf: number;
  mo: number;
  note?: string;
}

export interface BookStore {
  name: string;
  city: string;
  center: string;
  opened: string;
  termStart: string;
  exp: string;
  noticeDays: number;
  noticeDeadline: string;
  noticeNote: string;
  nextAction: string;
  runway: string;
  runwayIfLost: string;
  options: BookOption[];
  psf: number;
  mo: number;
  sf: number;
  landlord: string;
  pastNote?: string;
  event?: { date: string; label: string; detail: string };
  step?: { date: string; psf: number; mo: number };
}

export interface BookDim {
  key: string;
  label: string;
  why: string;
  best: string;
  r: Record<string, [Rating, string]>;
}

export type Text = string | number | null | undefined;

export interface Abstract {
  [field: string]: unknown;
  renewal_options?: {
    label: string;
    term_start: string;
    term_end: string;
    rent_detail: string;
    notice_window: string;
    notice_deadline: string;
  }[];
  rent_schedule?: {
    period_start: string;
    period_end: string;
    monthly: number | null;
    annual: number | null;
    psf_annual: number | null;
    note: string;
  }[];
  nnn_cam?: Record<string, Text>;
  sources?: { fact: string; doc: string; page_or_section: string }[];
}

export interface LeaseBookData {
  builtOn: string;
  order: string[];
  stores: Record<string, BookStore>;
  dims: BookDim[];
  abstracts: Record<string, Abstract>;
}

export const LEASE_BOOK = BOOK_JSON as unknown as LeaseBookData;

/**
 * The signed leases, amendments and supporting letters for each BCS store. `file` names a PDF in
 * src/lib/data/lease-docs/<store>/ (never in a public folder): it is served only to signed-in people by
 * /leases/docs/<store>/<file>. Without `file` the Lease documents tab shows "Not uploaded yet".
 */
export interface LeaseDocument {
  title: string;
  note?: string;
  file?: string;
}

/** Where a document opens (inline PDF), or null when it has not been uploaded. */
export function leaseDocumentUrl(
  store: string,
  doc: LeaseDocument,
): string | null {
  return doc.file
    ? `/leases/docs/${encodeURIComponent(store)}/${encodeURIComponent(doc.file)}`
    : null;
}

export const LEASE_DOCUMENTS: Record<string, LeaseDocument[]> = {
  dodge: [
    {
      title: "5. Lease (Beverly Hills Plaza-Omaha) 8.31.21",
      file: "5-lease-beverly-hills-plaza-omaha-8-31-21.pdf",
    },
    {
      title: "5.1 Lease Term Agreement 12.16.21",
      file: "5-1-lease-term-agreement-12-16-21.pdf",
    },
  ],
  "grand-island": [
    {
      title: "4. Lease Agreement (Grand Island, NE) 7.2.21",
      file: "4-lease-agreement-grand-island-ne-7-2-21.pdf",
    },
    {
      title: "4.1 Amendment to Lease Agreement (Grand Island) 9.27.21",
      file: "4-1-amendment-to-lease-agreement-grand-island-9-27-21.pdf",
    },
    {
      title: "4.2 Memorandum of Understanding 10.7.22",
      file: "4-2-memorandum-of-understanding-10-7-22.pdf",
    },
  ],
  bellevue: [
    {
      title: "2. Lease Agreement 9.16.20",
      file: "2-lease-agreement-9-16-20.pdf",
    },
    {
      title: "2.1 Commencement Letter 10.12.20",
      file: "2-1-commencement-letter-10-12-20.pdf",
    },
    {
      title: "Bellevue, two year lease extension, Aug 2025",
      note: "Extension through 2/28/2028; replaced the original options",
      file: "bellevue-two-year-lease-extension-aug-2025.pdf",
    },
  ],
  "lees-summit": [
    {
      title: "7. Lease Agmt (Lee's Summit) 5.20.21",
      file: "7-lease-agmt-lees-summit-5-20-21.pdf",
    },
    {
      title: "7.1 Exhibit C-1 Tenant's Affidavit 11.17.21",
      file: "7-1-exhibit-c-1-tenants-affidavit-11-17-21.pdf",
    },
    {
      title: "7.1.1 Lees Summit, MO Plans - 6-8-21",
      file: "7-1-1-lees-summit-mo-plans-6-8-21.pdf",
      note: "Construction plans",
    },
    {
      title: "7.2 Exhibit D Letter of Acceptance 7.12.21",
      file: "7-2-exhibit-d-letter-of-acceptance-7-12-21.pdf",
    },
    {
      title: "7.3 Exhibit D-1 Rent Commencement Lees Summit",
      file: "7-3-exhibit-d-1-rent-commencement-lees-summit.pdf",
    },
    {
      title: "7.4 Landlord Assignment And Assumption Of Leases",
      file: "7-4-landlord-assignment-and-assumption-of-leases.pdf",
    },
    {
      title: "7.5. Estoppel Letter-Lee's Summit 6.30.22",
      file: "7-5-estoppel-letter-lees-summit-6-30-22.pdf",
    },
    {
      title: "7.6 Lease Assignment -Lee's Summit 7.26.22",
      file: "7-6-lease-assignment-lees-summit-7-26-22.pdf",
    },
  ],
  kearney: [
    {
      title: "1. Oak Park (Kearney) - BCS Lease - Final 08-27-2020",
      file: "1-oak-park-kearney-bcs-lease-final-08-27-2020.pdf",
    },
    {
      title: "1.1 Lease Term Agreement 12.23.20",
      file: "1-1-lease-term-agreement-12-23-20.pdf",
    },
    {
      title: "BCS Kearney lease renewal 10.14",
      file: "bcs-kearney-lease-renewal-10-14.pdf",
      note: "First Amendment, Oct 2025 (renewal through 12/31/2028)",
    },
  ],
  empire: [
    {
      title: "3. Shopping Center Lease Sioux Falls, SD 5.24.21",
      file: "3-shopping-center-lease-sioux-falls-sd-5-24-21.pdf",
    },
    {
      title: "3.1 First Amendment to Lease",
      file: "3-1-first-amendment-to-lease.pdf",
    },
  ],
  dawley: [
    {
      title: "6. Lease Agreement Sioux Falls (Dawley) 11.4.2021",
      file: "6-lease-agreement-sioux-falls-dawley-11-4-2021.pdf",
    },
    {
      title: "6.1 Confirmation of Delivery Date 8.23.22",
      file: "6-1-confirmation-of-delivery-date-8-23-22.pdf",
    },
    {
      title: "6.2 Certificate of Occupancy for 5902 E 18th St",
      file: "6-2-certificate-of-occupancy-for-5902-e-18th-st.pdf",
    },
    {
      title: "6.3 LL Assignment and Assumption of Lease 12.17.2021",
      file: "6-3-ll-assignment-and-assumption-of-lease-12-17-2021.pdf",
    },
    {
      title: "6.4 First Amendment to Lease Agreement 2.20.2023",
      file: "6-4-first-amendment-to-lease-agreement-2-20-2023.pdf",
    },
  ],
};
