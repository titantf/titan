// Work package: events — extra scheduled jobs owned by this package (append here).
import { DAILY_RAID_GAMEMODES } from "@hype/db";
import {
	addChristmasEvent,
	dressChristmasEvent,
} from "../services/events/christmas-event";
import { fixLegacyEventsOnce } from "../services/events/legacy-fix";
import { reportStartingSoon, startDailyRaid } from "../services/events/reports";
import {
	addNewYearEventOnce,
	addPetWeekEventOnce,
	dateSmissmasSnowOnce,
	drawNewYearOnce,
	dropClosedSmissmasRewardsOnce,
	linkSmissmasCampaignOnce,
	openSmissmasCampaignOnce,
	seedSeasonalEventsOnce,
} from "../services/events/seasonal-seed";
import { raidMatches } from "../services/game/economy/boosts";
import { liveRows } from "../services/servers/live-state/read";
import { familyPhotoJob } from "./family-photo";
import { huntJob } from "./hunt";
import { adventJobs } from "./pkg-advent";
import { secretSantaJobs } from "./secret-santa";
import { stormsJob } from "./storms";
import { tournamentsJob } from "./tournaments";
import { tugOfWarJob } from "./tug-of-war";
import { defineJob, type Job } from "./types";

/**
 * Raid modes a server that is up runs (its hostname names the mode, as the
 * raid boost matches it), so a mode no server runs is never picked (#1300).
 * All modes when no server is up, so a poller outage never empties the pool.
 */
async function liveRaidPool(now: Date): Promise<readonly string[]> {
	const hosts = (await liveRows(now)).map((r) => r.hostname);
	const live = DAILY_RAID_GAMEMODES.filter((g) =>
		hosts.some((h) => raidMatches(g, h))
	);
	return live.length > 0 ? live : DAILY_RAID_GAMEMODES;
}

/** Legacy dailyraid.php: pick a new 2x gems/XP gamemode every day. */
const dailyRaid = defineJob({
	name: "daily-raid",
	onTheMinute: true,
	async run(ctx) {
		// Idempotent: one raid per UTC day (unique DailyRaid.day). Also runs
		// on start, which catches up a missed day and re-picks a retired mode.
		const now = new Date();
		const pool = await liveRaidPool(now);
		const { created, raid } = await startDailyRaid(now, undefined, pool);
		ctx.log(created ? "daily raid started" : "daily raid already set", {
			gamemode: raid?.gamemode,
			pool,
		});
		return { created, gamemode: raid?.gamemode ?? null };
	},
	runOnStart: true,
	schedule: "1 0 * * *", // daily 00:01 UTC
	timeoutMs: 5 * 60_000,
});

/**
 * "Starting soon" again, half an hour and five minutes before an event. Run by
 * the delayed job queue at those moments (./stream/arm-rules.ts); the schedule
 * is the backstop. Idempotent: each event and start time is claimed once.
 */
export const eventReportHalfHour = defineJob({
	name: "event-report-30min",
	async run(ctx) {
		const result = await reportStartingSoon("half-hour", new Date());
		if (result.events.length > 0) {
			ctx.log("announced events starting in 30 minutes", { ...result });
		}
		return result;
	},
	schedule: "*/5 * * * *",
	timeoutMs: 60_000,
});

export const eventReportFiveMinutes = defineJob({
	name: "event-report-5min",
	async run(ctx) {
		const result = await reportStartingSoon("five-minutes", new Date());
		if (result.events.length > 0) {
			ctx.log("announced events starting in 5 minutes", { ...result });
		}
		return result;
	},
	schedule: "*/5 * * * *",
	timeoutMs: 60_000,
});

/**
 * The seasonal events the site itself proves (#144), added once; a no-op from
 * then on. After that staff keep the list in the admin panel.
 */
const seedSeasonalEvents = defineJob({
	name: "seed-seasonal-events",
	async run(ctx) {
		const result = await seedSeasonalEventsOnce();
		if (result) {
			ctx.log("added the first seasonal events", { ...result });
		}
		const steps = [
			await linkSmissmasCampaignOnce(),
			await addNewYearEventOnce(),
			await drawNewYearOnce(),
			await addPetWeekEventOnce(),
			await dateSmissmasSnowOnce(),
			await dropClosedSmissmasRewardsOnce(),
			await openSmissmasCampaignOnce(),
		];
		const changed = steps.reduce((sum, step) => sum + (step?.changed ?? 0), 0);
		return { changed: (result?.changed ?? 0) + changed };
	},
	runOnStart: true,
	schedule: "11 * * * *",
	timeoutMs: 60_000,
});

/** Christmas Day on the calendar, so it is announced like every event (#402). */
const christmasEvent = defineJob({
	name: "add-christmas-event",
	async run(ctx) {
		const added = await addChristmasEvent();
		if (added) {
			ctx.log("added Christmas Day to the events calendar");
		}
		const dressed = await dressChristmasEvent();
		return { added, dressed };
	},
	runOnStart: true,
	schedule: "13 * * * *",
	timeoutMs: 60_000,
});

/**
 * Events of the old site: right ends for the yearly copies and texts without
 * slash escapes (#1995). A one-time step at the first deploy, then one read.
 */
const fixLegacyEvents = defineJob({
	name: "fix-legacy-events",
	async run(ctx) {
		const result = await fixLegacyEventsOnce(new Date());
		if (result) {
			ctx.log("old events corrected", { ...result });
		}
		return result;
	},
	runOnStart: true,
	schedule: "17 * * * *",
	timeoutMs: 60_000,
});

// The seasonal event jobs (advent calendar: ./pkg-advent.ts, Secret Santa:
// ./secret-santa.ts), the Overcharge Storms (./storms.ts), The Hunt
// (./hunt.ts), Black vs White (./tug-of-war.ts) and the tournaments
// (./tournaments.ts) are registered here because jobs/index.ts is on the
// long-file baseline and must not grow.
export const eventsJobs: Job[] = [
	dailyRaid,
	eventReportHalfHour,
	eventReportFiveMinutes,
	seedSeasonalEvents,
	christmasEvent,
	fixLegacyEvents,
	familyPhotoJob,
	stormsJob,
	huntJob,
	tournamentsJob,
	tugOfWarJob,
	...adventJobs,
	...secretSantaJobs,
];
