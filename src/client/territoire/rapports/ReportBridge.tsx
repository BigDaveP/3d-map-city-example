"use client";
/**
 * Pont entre la page de rapport (rendue par le serveur) et la scène persistante de la mise en page :
 * dit quel rapport est ouvert, avec sa graine, et l'efface en quittant la page. Ne rend rien.
 */
import { useEffect } from "react";
import type { DirectionId } from "@/lib/rapports/directions";
import type { ReportSeed } from "@/lib/rapports/model";
import { closeReport, openReport } from "./reportStore";

export function ReportBridge({ direction, seed }: { direction: DirectionId | "index"; seed: ReportSeed | null }) {
  useEffect(() => {
    openReport(direction, seed);
    return () => closeReport();
  }, [direction, seed]);
  return null;
}
