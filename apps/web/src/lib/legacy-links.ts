import type { Route } from "next";
import { permanentRedirect } from "next/navigation";

import { apiGetOrNull } from "@/lib/api";

const LEGACY_ID_RE = /^\d{1,10}$/u;

export type LegacyLinkKind = "event" | "post" | "vote" | "workshop";

/**
 * Old titan.tf links carry numeric legacy ids (`/events/45`, `/posts/123`);
 * pages are keyed by ObjectId now. For a numeric `id`, resolves the imported
 * document and permanently redirects to `to(newId)`; otherwise returns so the
 * page carries on (an unknown legacy id falls through to the page's 404).
 */
export async function redirectLegacyId(
	kind: LegacyLinkKind,
	id: string,
	to: (id: string) => string
): Promise<void> {
	if (!LEGACY_ID_RE.test(id)) {
		return;
	}
	const hit = await apiGetOrNull<{ id: string }>(
		`/api/core/legacy/${kind}/${id}`
	);
	if (hit) {
		permanentRedirect(to(hit.id) as Route);
	}
}
