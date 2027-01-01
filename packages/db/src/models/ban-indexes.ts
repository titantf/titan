// Ban indexes and the fields that say where a ban came from, kept out of
// core.ts (that file is on the file-length list and may only shrink).
import type { Schema } from "mongoose";

/** Where a ban came from. */
export const banSourceFields = {
	/** Number of the player or content report staff gave it from (#2066). */
	reportNumber: { type: Number },
	/**
	 * SourceBans++ `bid` of an imported legacy in-game ban; set only by the
	 * import (packages/migrate/src/sbpp.ts), which upserts by it.
	 */
	sbppId: { type: Number },
} as const;

/** Declares the indexes of the Ban schema. */
export function indexBanSchema(schema: Schema): void {
	schema.index({ steamId: 1, createdAt: -1 });
	schema.index({ userId: 1, createdAt: -1 });
	// The community Discord ban sync (#1361, apps/server services/discord-bans)
	// reads the rows tied to a Discord account.
	schema.index(
		{ discordUserId: 1, createdAt: -1 },
		{ partialFilterExpression: { discordUserId: { $exists: true } } }
	);
	// The bans lifted lately (apps/server services/game/server-admin/ban-lifts.ts):
	// every official game server asks for them every 5 minutes.
	schema.index(
		{ revokedAt: -1 },
		{ partialFilterExpression: { revokedAt: { $exists: true } } }
	);
	// The bans a report shows (apps/server services/admin/ban-report.ts).
	schema.index(
		{ reportNumber: 1 },
		{ partialFilterExpression: { reportNumber: { $exists: true } } }
	);
	// One document per imported SourceBans++ ban. These carry no `legacyId`:
	// in this collection every `legacyId` is a row of the legacy `ban` table.
	schema.index(
		{ sbppId: 1 },
		{ partialFilterExpression: { sbppId: { $exists: true } }, unique: true }
	);
}
