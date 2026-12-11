// Whether the festive contracts are on offer, read from the Christmas
// season's own API (GET /api/christmas/contracts, public, the viewer is
// optional). The /legends lines about festive contracts and Santa Hat 2026
// show only while it answers `open: true`, so they come back by themselves
// the day the season ships. Any failure (no such route yet, a network error,
// another shape) is closed. The read is passed in (lib/festive-contracts.ts
// passes the site's public read), so the gate is tested without module mocks.
import { z } from "zod";

/** The season's contracts read (feat/christmas-season-1208). */
export const FESTIVE_CONTRACTS_PATH = "/api/christmas/contracts";

/**
 * The one field the gate uses from `festiveContractsResponseSchema`. When the
 * Christmas season branch merges, its own contract type replaces this schema.
 */
const festiveOpenSchema = z.object({ open: z.boolean() });

/** True only when `get` answers the season read and says it is open. */
export async function festiveOpenFrom(
	get: (path: string) => Promise<unknown>
): Promise<boolean> {
	try {
		const answer = festiveOpenSchema.safeParse(
			await get(FESTIVE_CONTRACTS_PATH)
		);
		return answer.success && answer.data.open;
	} catch {
		return false;
	}
}
