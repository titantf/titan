"use client";

import type { PlusTierId } from "@hype/contracts/plus-tiers";
import dynamic from "next/dynamic";
import { optionalPart } from "@/lib/optional-part";

/*
 * Most profiles have no Titan+ crest: its art comes in a chunk of its own, not
 * with every profile's first load (bundle budget).
 */
const PlusTierChip = dynamic(() =>
	optionalPart(import("./plus-tier-chip").then((m) => m.PlusTierChip))
);

/** The Titan+ crest of a profile that has one; nothing, and no chunk, else. */
export function PlusTierChipLazy({
	tier,
}: {
	tier: PlusTierId | null | undefined;
}) {
	return tier ? <PlusTierChip tier={tier} /> : null;
}
