"use client";
/**
 * Pont entre la page de rapport (rendue par le serveur) et la scène persistante de la mise en page :
 * dit quel rapport est ouvert, avec sa graine, et l'efface en quittant la page. Ne rend rien.
 *
 * L'effet ne dépend que de la direction : la graine arrive comme un nouvel objet à chaque rendu de la
 * page, et fermer puis rouvrir le rapport reprendrait son heure (`t0`). Une même direction garde la
 * graine du premier rendu (elle ne dépend que de la direction).
 */
import { useEffect } from "react";
import type { DirectionId } from "@/lib/rapports/directions";
import type { ReportSeed } from "@/lib/rapports/model";
import { closeReport, openReport } from "./reportStore";

export function ReportBridge({ direction, seed }: { direction: DirectionId | "index"; seed: ReportSeed | null }) {
  useEffect(() => {
    openReport(direction, seed);
    return () => closeReport();
  }, [direction]); // la graine suit la direction : elle n'est pas une dépendance
  return null;
}
