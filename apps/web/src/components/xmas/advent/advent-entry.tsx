import type { AdventState } from "@hype/contracts/advent";

import { apiGet } from "@/lib/api";

import { AdventBand } from "./advent-band";

/**
 * The advent calendar's row for a page that lists seasonal things (the
 * Calendar page). A server component that asks for the state itself, so the
 * page only places it; it renders nothing when no calendar is open.
 */
export async function AdventEntry({ className }: { className?: string }) {
	const state = await apiGet<AdventState>("/api/advent").catch(() => null);
	return <AdventBand className={className} state={state} />;
}
