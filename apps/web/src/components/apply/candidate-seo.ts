import type { CandidateSummary } from "@hype/contracts/staff-applications";
import type { Metadata } from "next";

import { describe, privateMetadata } from "@/lib/seo";
import { ROLES } from "./staff-roles";

type Shown = Pick<CandidateSummary, "id" | "person" | "pitch" | "position">;

/** Candidates share their page to gather support: it says who and for what. */
export function candidateSeo({ id, person, pitch, position }: Shown): Metadata {
	const role = ROLES.find((r) => r.position === position)?.title ?? "staff";
	return privateMetadata({
		description: describe(
			`${person.name} applies for ${role} on Titan. ${pitch}`
		),
		path: `/apply/candidates/${id}`,
		title: `${person.name} for ${role} · Staff candidates`,
	});
}
