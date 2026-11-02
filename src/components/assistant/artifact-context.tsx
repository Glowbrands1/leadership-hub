"use client";

import { createContext, useContext } from "react";

export interface ArtifactDoc {
  title: string;
  markdown: string;
}
export interface ArtifactApi {
  open: (doc: ArtifactDoc) => void;
}

export const ArtifactContext = createContext<ArtifactApi>({ open: () => {} });
export const useArtifacts = () => useContext(ArtifactContext);
