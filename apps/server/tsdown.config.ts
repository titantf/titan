import { defineConfig } from "tsdown";

export default defineConfig({
	clean: true,
	deps: {
		alwaysBundle: [/@hype\/.*/],
		// One copy of the driver/BSON at runtime: better-auth (external) and
		// mongoose must share the same ObjectId class, or casts fail.
		neverBundle: [
			"bun",
			"bson",
			"mongodb",
			"mongoose",
			/^mongoose\//,
			/^mongodb\//,
		],
	},
	// sync-indexes ships in the image as the one-shot deploy step (Dockerfile);
	// retention-count is the read-only count pass of the retention sweep;
	// email-test-send mails every template to a staff inbox; gallery-import
	// loads the picture walls from R2 (deploy step, once); backfill-admin-xp
	// rebuilds staff admin XP from past work (#1202, rerunnable);
	// backfill-bounty-heads gives hunters the heads they took before a head was
	// an item (#52, rerunnable, dry run by default);
	// backfill-item-levels rolls levels on copies older than item levels
	// (#851, rerunnable, dry run by default); backfill-discord-bans runs the
	// titan.tf <-> Discord ban sync once (#1361, dry run by default);
	// backfill-medal-items marks held medals and board titles new once and gives
	// every player the medals they earned (#226, rerunnable, dry run by default);
	// collectable-usable-fix turns collectable copies of usable items back into
	// the plain item (#821, dry run by default); restore-sourcebans-bans puts
	// the SourceBans bans lifted on 14 Dec 2026 back (#600, dry run by default);
	// settle-full-quests completes and pays daily contracts stuck at their goal
	// (#1434, rerunnable, dry run by default);
	// two-step switches staff two-step sign-in on or off and resets a lost
	// device, the owner's too (#484, dry run by default);
	// give-item gives one player one free copy of an item, once (#1485, dry run
	// by default).
	entry: {
		"backfill-admin-xp": "./src/scripts/backfill-admin-xp.ts",
		"backfill-bounty-heads": "./src/scripts/backfill-bounty-heads.ts",
		"backfill-discord-bans": "./src/scripts/backfill-discord-bans.ts",
		"backfill-item-levels": "./src/scripts/backfill-item-levels.ts",
		"backfill-medal-items": "./src/scripts/backfill-medal-items.ts",
		"collectable-usable-fix": "./src/scripts/collectable-usable-fix.ts",
		"email-test-send": "./src/scripts/email-test-send.ts",
		"gallery-import": "./src/scripts/gallery-import.ts",
		"give-item": "./src/scripts/give-item.ts",
		index: "./src/index.ts",
		"restore-sourcebans-bans": "./src/scripts/restore-sourcebans-bans.ts",
		"retention-count": "./src/scripts/retention-count.ts",
		"settle-full-quests": "./src/scripts/settle-full-quests.ts",
		"sync-indexes": "./src/scripts/sync-indexes.ts",
		"two-step": "./src/scripts/two-step.ts",
	},
	format: "esm",
	outDir: "./dist",
});
