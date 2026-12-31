import { defineConfig } from "tsdown";

export default defineConfig({
	clean: true,
	deps: {
		alwaysBundle: [/@hype\/.*/],
		// One copy of the driver/BSON at runtime: better-auth (external) and
		// mongoose must share the same ObjectId class, or casts fail.
		neverBundle: [
			"bun",
			"bun:jsc",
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
	// import-sourcebans-comms puts the old SourceBans mutes and gags on the Ban
	// Board (#433, rerunnable, dry run by default);
	// settle-full-quests completes and pays daily contracts stuck at their goal
	// (#1434, rerunnable, dry run by default);
	// backfill-weapon-rarity gives the custom weapons kept before #1656 the
	// rarity of their stats, and backfill-weapon-robots the Mythic and Exotic ones
	// with random stats from before #2929 a robot (both rerunnable, dry run by default);
	// backfill-mission-runs gives MvM runs saved before #1893 their server and
	// classes, from their waves (rerunnable, dry run by default);
	// repair-old-run-ids fills in the missing last digit of the SteamIDs of the
	// 2018 MvM runs (#2878), where one known player fits (rerunnable, dry run by
	// default);
	// backfill-player-return counts the days since 13 Dec 2026 for the admin page
	// Retention (#2091, rerunnable, dry run by default);
	// backfill-kept-trade-flags opens trading, gifts and the market for the robot
	// heads and custom weapons made before #1718, and backfill-robot-head-pictures
	// gives those heads their own picture (both rerunnable, dry run by default);
	// redraw-painted-avatars gives the Titan 3D avatars saved before #1833 a
	// see-through picture (rerunnable, dry run by default);
	// rename-mission-runs gives MvM runs saved under a title the name of their
	// mission file (#2944, rerunnable, dry run by default);
	// two-step switches staff two-step sign-in on or off and resets a lost
	// device, the owner's too (#484, dry run by default);
	// pay-missed-levels pays the level-up rewards missed when several levels came
	// at once (#1701, rerunnable, dry run by default);
	// pay-episode-bonus pays the bonus XP won Machine Attacks episodes did not get
	// (#1789, rerunnable, dry run by default);
	// pay-refused-contracts pays 14 won team contracts the website refused (#1990,
	// rerunnable, dry run by default);
	// give-item gives one player one free copy of an item, once (#1485, dry run
	// by default);
	// old-comments-to-pages copies old event, vote, workshop and trade comments
	// into the comments of their pages (#1636, rerunnable, dry run by default);
	// backfill-legend-titles gives the Legend titles to players who helped beat
	// one before the contracts came (#1715, rerunnable, dry run by default);
	// held-steps brings the campaign tasks on hold since 17 Dec back with their
	// right rules (#1773, rerunnable, dry run by default);
	// welcome-boost-launch turns the welcome XP boost on and gives it to recent
	// players (#1716, rerunnable, dry run by default);
	// welcome-credits-launch does the same for the credits of new players;
	// workshop-creator-copies gives creators the missing copy of their accepted
	// Workshop item (#473, rerunnable, dry run by default);
	// backfill-title-history writes the past holders of the daily titles (#843,
	// rerunnable, dry run by default);
	// move-adopted-pets gives everyone the pet they once picked with !pets as an
	// item (#2012, rerunnable, dry run by default);
	// move-updates moves the old patch notes and the in-game news into the one
	// list of updates (#1962, rerunnable, dry run by default);
	// restore-broken-weapons brings back, as Broken, the kept weapons a break
	// deleted before #1599 (rerunnable, dry run by default);
	// correct-exp-packs takes back the XP that EXP packs gave above their label
	// (#2050, rerunnable, dry run by default);
	// mark-achievement-tiers notes the achievement coins players already have,
	// so nobody is told about them (#343, after the deploy and after a backfill
	// of player numbers, rerunnable, dry run by default).
	entry: {
		"backfill-admin-xp": "./src/scripts/backfill-admin-xp.ts",
		"backfill-bounty-heads": "./src/scripts/backfill-bounty-heads.ts",
		"backfill-discord-bans": "./src/scripts/backfill-discord-bans.ts",
		"backfill-item-levels": "./src/scripts/backfill-item-levels.ts",
		"backfill-legend-titles": "./src/scripts/backfill-legend-titles.ts",
		"backfill-kept-trade-flags": "./src/scripts/backfill-kept-trade-flags.ts",
		"backfill-medal-items": "./src/scripts/backfill-medal-items.ts",
		"backfill-player-return": "./src/scripts/backfill-player-return.ts",
		"backfill-robot-head-pictures":
			"./src/scripts/backfill-robot-head-pictures.ts",
		"backfill-title-history": "./src/scripts/backfill-title-history.ts",
		"backfill-mission-runs": "./src/scripts/backfill-mission-runs.ts",
		"backfill-weapon-rarity": "./src/scripts/backfill-weapon-rarity.ts",
		"backfill-weapon-robots": "./src/scripts/backfill-weapon-robots.ts",
		"collectable-usable-fix": "./src/scripts/collectable-usable-fix.ts",
		"correct-exp-packs": "./src/scripts/correct-exp-packs.ts",
		"email-test-send": "./src/scripts/email-test-send.ts",
		"gallery-import": "./src/scripts/gallery-import.ts",
		"give-item": "./src/scripts/give-item.ts",
		"held-steps": "./src/scripts/held-steps.ts",
		"import-sourcebans-comms": "./src/scripts/import-sourcebans-comms.ts",
		index: "./src/index.ts",
		"mark-achievement-tiers": "./src/scripts/mark-achievement-tiers.ts",
		"move-adopted-pets": "./src/scripts/move-adopted-pets.ts",
		"move-updates": "./src/scripts/move-updates.ts",
		"old-comments-to-pages": "./src/scripts/old-comments-to-pages.ts",
		"pay-episode-bonus": "./src/scripts/pay-episode-bonus.ts",
		"pay-missed-levels": "./src/scripts/pay-missed-levels.ts",
		"pay-refused-contracts": "./src/scripts/pay-refused-contracts.ts",
		"redraw-painted-avatars": "./src/scripts/redraw-painted-avatars.ts",
		"rename-mission-runs": "./src/scripts/rename-mission-runs.ts",
		"repair-old-run-ids": "./src/scripts/repair-old-run-ids.ts",
		"restore-broken-weapons": "./src/scripts/restore-broken-weapons.ts",
		"restore-sourcebans-bans": "./src/scripts/restore-sourcebans-bans.ts",
		"retention-count": "./src/scripts/retention-count.ts",
		"settle-full-quests": "./src/scripts/settle-full-quests.ts",
		"sync-indexes": "./src/scripts/sync-indexes.ts",
		"two-step": "./src/scripts/two-step.ts",
		"welcome-boost-launch": "./src/scripts/welcome-boost-launch.ts",
		"welcome-credits-launch": "./src/scripts/welcome-credits-launch.ts",
		"workshop-creator-copies": "./src/scripts/workshop-creator-copies.ts",
	},
	format: "esm",
	outDir: "./dist",
});
