// Job registry. Pre-wired: packages edit only their own job file; add new
// jobs to `jobs` below (append only).
import { job as calculateTrending } from "./calculate-trending";
import { job as drawGiveaways } from "./draw-giveaways";
import { job as drawJackpot } from "./draw-jackpot";
import { job as drawLottery } from "./draw-lottery";
import { job as eventReport } from "./event-report";
import { job as eventReportDaily } from "./event-report-daily";
import { job as eventReportHourly } from "./event-report-hourly";
import { galleryVideoSweepJob } from "./gallery-video-sweep";
import { lateJobsWatch } from "./late-jobs";
import { adminJobs } from "./pkg-admin";
import { bulkJobsJobs } from "./pkg-bulk-jobs";
import { casinoJobs } from "./pkg-casino";
import { challengesJobs } from "./pkg-challenges";
import { chatJobs } from "./pkg-chat";
import { coinflipJobs } from "./pkg-coinflip";
import { commerceJobs } from "./pkg-commerce";
import { coreJobs } from "./pkg-core";
import { dailyQuotesJobs } from "./pkg-daily-quotes";
import { emailJobs } from "./pkg-email";
import { eventsJobs } from "./pkg-events";
import { factionsJobs } from "./pkg-factions";
import { fortuneJobs } from "./pkg-fortune";
import { forumJobs } from "./pkg-forum";
import { gameJobs } from "./pkg-game";
import { guildsJobs } from "./pkg-guilds";
import { inventoryJobs } from "./pkg-inventory";
import { jobPoolJobs } from "./pkg-job-pool";
import { marketJobs } from "./pkg-market";
import { missionPoolJobs } from "./pkg-mission-pools";
import { progressionJobs } from "./pkg-progression";
import { pushJobs } from "./pkg-push";
import { retentionJobs } from "./pkg-retention";
import { serversJobs } from "./pkg-servers";
import { socialJobs } from "./pkg-social";
import { statsJobs } from "./pkg-stats";
import { supportJobs } from "./pkg-support";
import { tradebotJobs } from "./pkg-tradebot";
import { updatesJobs } from "./pkg-updates";
import { workshopJobs } from "./pkg-workshop";
import { job as resetWeeklyRewards } from "./reset-weekly-rewards";
import type { Job } from "./types";
import { job as updateAvatars } from "./update-avatars";

export const jobs: readonly Job[] = [
	drawLottery,
	drawGiveaways,
	drawJackpot,
	resetWeeklyRewards,
	eventReport,
	eventReportDaily,
	eventReportHourly,
	calculateTrending,
	updateAvatars,
	...adminJobs,
	...inventoryJobs,
	...commerceJobs,
	...marketJobs,
	...coinflipJobs,
	...casinoJobs,
	...socialJobs,
	...forumJobs,
	...chatJobs,
	...challengesJobs,
	...progressionJobs,
	...jobPoolJobs,
	...eventsJobs,
	...workshopJobs,
	...serversJobs,
	...missionPoolJobs,
	...supportJobs,
	...statsJobs,
	...coreJobs,
	...tradebotJobs,
	...guildsJobs,
	...gameJobs,
	...pushJobs,
	...factionsJobs,
	...retentionJobs,
	...fortuneJobs,
	...updatesJobs,
	...emailJobs,
	...bulkJobsJobs,
	...dailyQuotesJobs,
	galleryVideoSweepJob,
	lateJobsWatch(() => jobs),
];

const jobsByName = new Map(jobs.map((j) => [j.name, j]));

/** The registered job called `name`, if any. */
export const findJob = (name: string): Job | undefined => jobsByName.get(name);
