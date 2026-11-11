"use client";

import dynamic from "next/dynamic";

// Speech recognition support can only be detected in the browser, so skip server rendering
// to avoid a hydration mismatch between the server's "not supported" text and the client's buttons.
const DictaphoneClient = dynamic(() => import("@/components/Dictaphone"), { ssr: false });

export default DictaphoneClient;
