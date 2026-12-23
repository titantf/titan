// Ended themes feed the job pool (#1411): once a challenge pack's end date
// passes, each of its challenges is written once as a normal job (its name and
// goal, sized for a job: ./theme-goals.ts) and takes turns on the board with
// the others. The hourly `convert-ended-themes` job does it, so no staff step
// is needed; packs that ended before (their end date was taken off by
// ./unlock-past.ts, which kept the old dates) are added by the first run.
//
// A job pays normal job rewards: the theme's own items, Flair and set bonus
// stay with the theme, and nothing here sets a season. One contract per
// challenge (`Contract.sourceChallengeId`, unique): a second run writes
// nothing, and a job staff switch off or edit stays the way they left it.
// Left out: packs with an event code, packs of an event (./event-packs.ts),
// packs made by players, battle pass packs, and packs staff switched off.
import {
	CampaignModel,
	ChallengeCategoryModel,
	ChallengeModel,
	ChallengeSetModel,
	ContractModel,
	LawModuleModel,
	mongoose,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import type { LawFilter } from "@hype/game-contract";

import {
	rewardItemIds,
	writeJob,
} from "../game/challenges-contracts/job-pool/write-job";
import { taskFilter } from "../progression/contract-templates";
import { EVENT_PACK_IDS } from "./event-packs";
import { planThemeJob, whyNotAJob } from "./theme-goals";
import {
	isBattlePassPack,
	type PackBefore,
	UNLOCK_PAST_MIGRATION_ID,
} from "./unlock-past";

type Id = mongoose.Types.ObjectId;

export interface ThemeJobsReport {
	created: string[];
	createdIds: Id[];
	/** Challenges that are a job already. */
	existing: number;
	/** Challenge and why it is not a job. */
	skipped: { name: string; reason: string }[];
	themes: string[];
}

interface Theme {
	_id: Id;
	name: string;
}

interface ChallengeRow {
	_id: Id;
	description?: string | null;
	filter?: unknown;
	lawModuleId?: Id | null;
	map?: string | null;
	name: string;
	parameters?: string | null;
	points?: number | null;
	setId: Id;
}

/** Packs of an event: they stay ended (#1495). */
const eventPacks = () =>
	EVENT_PACK_IDS.map((id) => new mongoose.Types.ObjectId(id));

/** Packs that ended before ./unlock-past.ts took their end date off. */
async function endedEarlier(now: Date): Promise<Id[]> {
	const marker = await mongoose.connection
		.collection<{
			_id: string;
			unexpired?: PackBefore[];
			weekly?: PackBefore[];
		}>("data_migrations")
		.findOne({ _id: UNLOCK_PAST_MIGRATION_ID });
	return [...(marker?.unexpired ?? []), ...(marker?.weekly ?? [])]
		.filter((p) => p.expiresAt && p.expiresAt.getTime() <= now.getTime())
		.map((p) => new mongoose.Types.ObjectId(p.id));
}

/** Titan's own public packs whose theme is over. */
async function endedThemes(now: Date): Promise<Theme[]> {
	const [packs, categories, campaigns] = await Promise.all([
		ChallengeSetModel.find(
			{
				$or: [
					{ expiresAt: { $lte: now, $ne: null } },
					{ _id: { $in: await endedEarlier(now) } },
				],
				_id: { $nin: eventPacks() },
				authorId: null,
				authorSteamId: { $in: [null, "", "0"] },
				code: { $in: [null, ""] },
				enabled: true,
				// The campaign of an event ends with it (#1495).
				eventId: null,
			},
			{ categoryId: 1, name: 1 }
		)
			.sort({ _id: 1 })
			.lean(),
		ChallengeCategoryModel.find({}, { name: 1 }).lean(),
		CampaignModel.find({}, { name: 1 }).lean(),
	]);
	const category = new Map(
		categories.map((c) => [String(c._id), c.name ?? ""])
	);
	const passes = campaigns.map((c) => c.name ?? "");
	return packs.filter(
		(p) =>
			!isBattlePassPack(
				p.name,
				category.get(String(p.categoryId)) ?? "",
				passes
			)
	);
}

/** The challenge's stored rule, or the one its legacy text gives. */
function filterOf(row: ChallengeRow): LawFilter {
	if (row.filter) {
		return row.filter as LawFilter;
	}
	return taskFilter({
		description: row.name,
		gamemode: "",
		goal: 1,
		lawModuleId: String(row.lawModuleId),
		map: row.map ?? "",
		parameters: row.parameters ?? "",
	});
}

/** `name`, or with the theme behind it when another contract has the name. */
async function freeName(name: string, theme: string): Promise<string> {
	const taken = await ContractModel.exists({ name });
	return taken ? `${name} (${theme})` : name;
}

type RewardItems = NonNullable<Awaited<ReturnType<typeof rewardItemIds>>>;

/** Writes one challenge as a job; a string says why it is not one. */
async function convert(
	row: ChallengeRow,
	theme: string,
	code: string,
	items: RewardItems
): Promise<{ id: Id; name: string } | string> {
	let filter: LawFilter;
	try {
		filter = filterOf(row);
	} catch (error) {
		return error instanceof Error ? error.message : "unreadable rule";
	}
	const reason = whyNotAJob(code, filter);
	if (reason) {
		return reason;
	}
	const plan = planThemeJob({
		code,
		description: row.description ?? "",
		filter,
		name: row.name,
		points: row.points ?? 1,
	});
	const name = await freeName(plan.name, theme);
	const id = await writeJob(
		{
			description: `From the ${theme} theme.`,
			event: plan.event,
			level: plan.level,
			name,
			origin: "theme",
			rewards: plan.rewards,
			sourceChallengeId: row._id,
			tasks: [
				{
					description: plan.task,
					filter,
					gamemode: (filter.gamemodes?.any ?? []).join(","),
					goal: plan.goal,
					lawModuleId: row.lawModuleId as Id,
					map: row.map ?? "",
					parameters: row.parameters ?? "",
				},
			],
			timeLimitSeconds: plan.timeLimitSeconds,
		},
		items
	);
	return { id, name };
}

/** Writes the challenges of every ended theme that are not a job yet. */
export async function convertEndedThemes(
	now = new Date()
): Promise<ThemeJobsReport> {
	const report: ThemeJobsReport = {
		created: [],
		createdIds: [],
		existing: 0,
		skipped: [],
		themes: [],
	};
	const themes = await endedThemes(now);
	if (themes.length === 0) {
		return report;
	}
	const rows = await ChallengeModel.find({
		setId: { $in: themes.map((t) => t._id) },
	})
		.sort({ _id: 1 })
		.lean<ChallengeRow[]>();
	const done = new Set(
		(
			await ContractModel.distinct("sourceChallengeId", {
				sourceChallengeId: { $in: rows.map((r) => r._id) },
			})
		).map(String)
	);
	report.existing = done.size;
	const open = rows.filter((r) => !done.has(String(r._id)));
	const items = await rewardItemIds();
	if (open.length === 0 || !items) {
		return report;
	}
	const modules = await LawModuleModel.find(
		{ _id: { $in: open.map((r) => r.lawModuleId).filter(Boolean) } },
		{ code: 1 }
	).lean();
	const codes = new Map(modules.map((m) => [String(m._id), String(m.code)]));
	const names = new Map(themes.map((t) => [String(t._id), t.name.trim()]));
	const touched = new Set<string>();
	for (const row of open) {
		const theme = names.get(String(row.setId)) ?? "";
		try {
			// biome-ignore lint/performance/noAwaitInLoops: names are checked one after the other
			const made = await convert(
				row,
				theme,
				codes.get(String(row.lawModuleId)) ?? "",
				items
			);
			if (typeof made === "string") {
				report.skipped.push({ name: `${theme}: ${row.name}`, reason: made });
				continue;
			}
			report.created.push(made.name);
			report.createdIds.push(made.id);
			touched.add(theme);
		} catch (error) {
			// Another replica wrote this one first.
			if (!isDuplicateKeyError(error)) {
				throw error;
			}
		}
	}
	report.themes = [...touched];
	return report;
}
