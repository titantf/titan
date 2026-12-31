// The campaigns whose rewards are titles (#1715), as normal challenge packs:
//
// - "Defeat the Legends": one contract per Legend, built from the loaded
//   roster (services/legends/roster.ts), so no Legend is named in code. A
//   Legend's contract comes with its first awake day. Its reward is the title
//   the Legend wears in game, as a title item in its team's colour. A beaten
//   Legend stays beaten (#1975); a Legend Egg brings it back and its fight
//   counts, so each contract can always be finished;
// - "Special Robots": one contract per kind (./title-packs-data.ts), each with
//   a title in that kind's colour, and one more title for all three.
//
// The `challenges-ensure-title-packs` job makes what is missing. Names, texts
// and goals are staff's after that, like the other packs. The titles are paid
// once per player by the normal payout (game/challenges-contracts/payout.ts).
import { LEGEND_COUNT, legendStatusAt } from "@hype/contracts/legends-hunt";
import { legendTitleKey } from "@hype/contracts/title-keys";
import {
	ChallengeModel,
	ChallengeRewardModel,
	ChallengeSetModel,
	ChallengeSetRewardModel,
	LawModuleModel,
	type mongoose,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";

import { legendTitle } from "../legends/news";
import { bossesOf } from "../legends/read";
import { huntAt } from "../legends/roster";
import {
	ensureTitleDefinition,
	type TitleDefinitionInput,
} from "../titles/grants";
import { ensureModeModules } from "./mode-modules";
import { categoryId, fillCategoryBanner } from "./season-pack";
import {
	SPECIAL_ROBOT_PACK,
	type TitlePack,
	type TitleStep,
} from "./title-packs-data";

type Id = mongoose.Types.ObjectId;

const BANNER = "/servers/covers/mvm.webp";
/** The picture shows the Legends of one roster, so each season needs its own. */
const LEGENDS_ART: Readonly<Record<number, string>> = {
	1: "/art/challenges/legends-s1.webp",
};
const LEGENDS_KEY = "legends-s";
const LEGENDS_KEY_RE = /^legends-s\d+$/u;

const TEAM_COLOR = { blu: "#99CCFF", red: "#FF4040" } as const;

interface RosterLegend {
	name: string;
	slot: number;
	team: string;
}

/** `Challenge.stepKey` of a Legend's contract. */
export const legendStepKey = (season: number, slot: number): string =>
	`legends/s${season}/${slot}`;

/** The title a Legend wears in game, as the title item players earn. */
export const legendWornTitle = (
	season: number,
	boss: RosterLegend
): TitleDefinitionInput => ({
	color: boss.team === "blu" ? TEAM_COLOR.blu : TEAM_COLOR.red,
	key: legendTitleKey(season, boss.slot),
	text: legendTitle(boss),
});

/** The text until #1975, when a beaten Legend still came back by itself. */
export const OLD_LEGEND_TEXT =
	"Hurt this Legend and be on the server when it is destroyed. It can appear in any wave on the MvM servers and visits the normal ones. A beaten Legend comes back for a rematch, which counts too.";

const legendStep = (season: number, boss: RosterLegend): TitleStep => ({
	description:
		"Hurt this Legend and be on the server when it is destroyed. Until it is beaten it can appear in any wave on the MvM servers and visits the normal ones. A Legend Egg brings a beaten Legend back, and that counts for everyone who helps.",
	goal: 1,
	key: legendStepKey(season, boss.slot),
	module: `destroy_legend_${boss.slot}`,
	name: `Help destroy ${legendTitle(boss)}`,
	title: legendWornTitle(season, boss),
});

/** The pack of the loaded roster, with the Legends that have been awake; null without one. */
async function legendPack(now: Date): Promise<TitlePack | null> {
	const hunt = await huntAt(now);
	if (!hunt) {
		return null;
	}
	const bosses = (await bossesOf(hunt._id)).filter(
		(boss) =>
			boss.slot >= 1 &&
			boss.slot <= LEGEND_COUNT &&
			legendStatusAt(boss, hunt.endsAt, now) !== "asleep"
	);
	return {
		bonus: null,
		category: "Legends",
		description:
			"Help destroy each Legend once and wear its title. A contract pays by itself, in any order.",
		image: LEGENDS_ART[hunt.season],
		key: `${LEGENDS_KEY}${hunt.season}`,
		name: "Defeat the Legends",
		steps: bosses.map((boss) => legendStep(hunt.season, boss)),
	};
}

async function addSteps(
	steps: readonly TitleStep[],
	at: {
		modules: ReadonlyMap<string, Id>;
		now: Date;
		session: mongoose.ClientSession;
		setId: Id;
		titles: ReadonlyMap<string, Id>;
	}
) {
	const made = await ChallengeModel.insertMany(
		steps.map((step) => ({
			authorId: null,
			description: step.description,
			filter: { v: 1 },
			lawModuleId: at.modules.get(step.module),
			name: step.name,
			points: step.goal,
			publishedAt: at.now,
			setId: at.setId,
			stepKey: step.key,
			unlockAt: at.now,
		})),
		{ session: at.session }
	);
	await ChallengeRewardModel.insertMany(
		made.map((c) => ({
			challengeId: c._id,
			itemId: at.titles.get(c.stepKey ?? ""),
			quantity: 1,
		})),
		{ session: at.session }
	);
}

/** The title items of the steps, by step key. */
async function stepTitles(steps: readonly TitleStep[]) {
	const out = new Map<string, Id>();
	for (const step of steps) {
		// biome-ignore lint/performance/noAwaitInLoops: at most seven title items, made once
		out.set(step.key, (await ensureTitleDefinition(step.title))._id);
	}
	return out;
}

/** Gives a pack that was made before its picture that picture. Staff's stays. */
async function fillImage({ image, key }: TitlePack) {
	if (image) {
		await ChallengeSetModel.updateOne(
			{ image: { $in: [null, ""] }, seasonKey: key },
			{ $set: { image } }
		);
	}
}

/** Makes the pack, or adds the steps an existing one lacks; the number of new steps. */
async function ensurePack(
	pack: TitlePack,
	at: { have: ReadonlySet<string>; modules: ReadonlyMap<string, Id>; now: Date }
): Promise<{ added: number; created: boolean }> {
	await fillImage(pack);
	const steps = pack.steps.filter((step) => !at.have.has(step.key));
	const nothing = { added: 0, created: false };
	if (steps.length === 0) {
		return nothing;
	}
	const titles = await stepTitles(steps);
	const bonus = pack.bonus ? await ensureTitleDefinition(pack.bonus) : null;
	await fillCategoryBanner({ banner: BANNER, category: pack.category });
	const category = await categoryId(pack.category, BANNER);
	try {
		return await withTransaction(async (session) => {
			const old = await ChallengeSetModel.findOne(
				{ seasonKey: pack.key },
				{ _id: 1 },
				{ session }
			).lean();
			if (old) {
				await addSteps(steps, { ...at, session, setId: old._id, titles });
				return { added: steps.length, created: false };
			}
			const [made] = await ChallengeSetModel.create(
				[
					{
						authorId: null,
						categoryId: category,
						description: pack.description,
						enabled: true,
						expiresAt: null,
						image: pack.image ?? "",
						name: pack.name,
						parkedAt: null,
						publishedAt: at.now,
						rewardRequirement: bonus ? 0 : -1,
						seasonKey: pack.key,
						unlockAt: at.now,
					},
				],
				{ session }
			);
			if (!made) {
				throw new Error("insert failed");
			}
			await addSteps(steps, { ...at, session, setId: made._id, titles });
			if (bonus) {
				await ChallengeSetRewardModel.insertMany(
					[{ itemId: bonus._id, quantity: 1, setId: made._id }],
					{ session }
				);
			}
			return { added: steps.length, created: true };
		});
	} catch (error) {
		// Another run made it: the set and step keys are unique.
		if (isDuplicateKeyError(error)) {
			return nothing;
		}
		throw error;
	}
}

/**
 * Hides the pack of an older roster, whose Legends no longer come back, and
 * shows the loaded one's again. A pack staff switched off stays off.
 */
async function parkOldRosters(current: string | null, now: Date) {
	const parked = await ChallengeSetModel.updateMany(
		{
			enabled: true,
			seasonKey: { $ne: current, $regex: LEGENDS_KEY_RE },
		},
		{ $set: { enabled: false, parkedAt: now } }
	);
	if (current) {
		await ChallengeSetModel.updateOne(
			{ parkedAt: { $ne: null }, seasonKey: current },
			{ $set: { enabled: true, parkedAt: null } }
		);
	}
	return parked.modifiedCount;
}

/** Contracts that still have the old text get the new one; a text staff wrote stays. */
async function renewLegendTexts(steps: readonly TitleStep[]) {
	const [first] = steps;
	if (first) {
		await ChallengeModel.updateMany(
			{
				description: OLD_LEGEND_TEXT,
				stepKey: { $in: steps.map((step) => step.key) },
			},
			{ $set: { description: first.description } }
		);
	}
}

export interface EnsureTitlePacksResult {
	/** Steps made, in new packs and in ones that existed. */
	added: number;
	created: string[];
	/** Packs of an older roster hidden now. */
	parked: number;
}

/** Makes the packs and steps that are missing. Safe to run at any time and from two servers at once. */
export async function ensureTitlePacks(
	now = new Date()
): Promise<EnsureTitlePacksResult> {
	await ensureModeModules();
	const legends = await legendPack(now);
	await renewLegendTexts(legends?.steps ?? []);
	const packs = [...(legends ? [legends] : []), SPECIAL_ROBOT_PACK];
	const steps = packs.flatMap((pack) => pack.steps);
	const [rows, have] = await Promise.all([
		LawModuleModel.find(
			{ code: { $in: steps.map((step) => step.module) } },
			{ code: 1 }
		).lean(),
		ChallengeModel.distinct("stepKey", {
			stepKey: { $in: steps.map((step) => step.key) },
		}),
	]);
	const at = {
		have: new Set(have.map(String)),
		modules: new Map(rows.map((row) => [row.code, row._id])),
		now,
	};
	const out: EnsureTitlePacksResult = {
		added: 0,
		created: [],
		parked: await parkOldRosters(legends?.key ?? null, now),
	};
	for (const pack of packs) {
		// biome-ignore lint/performance/noAwaitInLoops: two packs, made one at a time
		const done = await ensurePack(pack, at);
		out.added += done.added;
		if (done.created) {
			out.created.push(pack.key);
		}
	}
	return out;
}
