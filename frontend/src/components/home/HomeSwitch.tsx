"use client";

import type { ReactNode } from "react";
import { DESKTOP, useMedia } from "@/lib/use-media";
import { DesktopMap } from "./DesktopMap";

/**
 * Phones and tablets get the search-first home. A desktop gets the live map instead (S1).
 * The server always sends the phone home, so `/` stays a static page, and CSS hides it on a
 * desktop until this swaps the map in.
 */
export function HomeSwitch({ children }: { children: ReactNode }) {
  return useMedia(DESKTOP) ? <DesktopMap /> : children;
}
