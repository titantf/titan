// The campaigns of the special game modes (titantf/titan#1977) as normal
// challenge packs, so they are tracked, shown and paid like every other one.
// ./mode-packs-data.ts says what is in them.
//
// The `challenges-ensure-mode-packs` job makes what is missing and hides a
// campaign while no server has a map of its mode; progress stays. Names, texts
// and rewards are staff's after that, like the season packs.
import { gameModeByName } from "@hype/contracts/game-modes";
import { campaignModes } from "@hype/contracts/mode-titles";
import { modeTitleKey } from "@hype/contracts/title-keys";
import {
	ChallengeModel,
	ChallengeSetModel,
	ChallengeSetRewardModel,
	GameServerModel,
	LawModuleModel,
	type mongoose,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";

import { serverModes } from "../game/challenges-contracts/game-fit";
import { coverFor, mapCovers } from "../maps/covers";
import { modeOfGroup } from "../servers/rotation-modes";
import { loadRotations } from "../servers/rotations";
import { LISTED_SERVERS } from "../servers/servers-live";
import { ensureTitleDefinition } from "../titles/grants";
import { ensureModeModules } from "./mode-modules";
import {
	MODE_CATEGORY,
	MODE_PACK_GEMS,
	MODE_PACK_XP,
	type ModePack,
} from "./mode-pack-steps";
import { MODE_PACKS } from "./mode-packs-data";
import {
	bannerOf,
	categoryId,
	fillCategoryBanner,
	rewardItems,
} from "./season-pack";

type Id = mongoose.Types.ObjectId;

const REWARDS = [
	{ itemLegacyId: 2302, quantity: MODE_PACK_XP },
	{ itemLegacyId: 2303, quantity: MODE_PACK_GEMS },
];

const CATEGORY = {
	bannerMap: MODE_PACKS[0]?.pictureMap,
	category: MODE_CATEGORY,
};

export type PackInPlay = (pack: ModePack) => boolean;

/**
 * Which campaigns can be played now; null while no server's maps are known. A
 * server of one mode names it with its tag: the Freak Fortress one has no map
 * pool to read (#7065).
 */
async function packsInPlay(): Promise<PackInPlay | null> {
	const [byServer, servers] = await Promise.all([
		loadRotations(),
		GameServerModel.find(LISTED_SERVERS)
			.select("tags")
			.lean<{ tags?: string[] | null }[]>(),
	]);
	const rotations = [...byServer.values()];
	if (rotations.length === 0) {
		return null;
	}
	const groups = rotations.flatMap((rotation) => rotation.groups);
	const modes = new Set([
		...groups.map((group) => modeOfGroup(group.name)?.id),
		...servers.flatMap(({ tags }) =>
			serverModes(tags ?? []).map((mode) => mode.id)
		),
	]);
	const maps = groups.flatMap((group) => group.maps);
	return ({ id, mapPrefix }) =>
		campaignModes(id).some((mode) => modes.has(gameModeByName(mode)?.id)) ||
		(mapPrefix !== undefined && maps.some((map) => map.startsWith(mapPrefix)));
}

interface MakeAt {
	covers: ReadonlyMap<string, string>;
	items: readonly { itemId?: Id | null; quantity: number }[];
	live: boolean;
	modules: ReadonlyMap<string, Id>;
	now: Date;
}

/** The set, its goals and rewards in one go; false when another run made it. */
async function makePack(pack: ModePack, at: MakeAt): Promise<boolean> {
	await fillCategoryBanner(CATEGORY);
	const category = await categoryId(MODE_CATEGORY, await bannerOf(CATEGORY));
	const image = coverFor(at.covers, pack.pictureMap);
	const title = await ensureTitleDefinition({
		...pack.title,
		key: modeTitleKey(pack.id),
	});
	try {
		await withTransaction(async (session) => {
			const [made] = await ChallengeSetModel.create(
				[
					{
						authorId: null,
						categoryId: category,
						description: pack.description,
						enabled: at.live,
						expiresAt: null,
						...(image ? { image } : {}),
						name: pack.name,
						parkedAt: at.live ? null : at.now,
						publishedAt: at.now,
						rewardRequirement: 0,
						seasonKey: pack.key,
						unlockAt: at.now,
					},
				],
				{ session }
			);
			if (!made) {
				throw new Error("insert failed");
			}
			await ChallengeModel.insertMany(
				pack.steps.map(({ key, module, ...step }) => ({
					...step,
					authorId: null,
					lawModuleId: at.modules.get(module),
					publishedAt: at.now,
					setId: made._id,
					stepKey: key,
					unlockAt: at.now,
				})),
				{ session }
			);
			await ChallengeSetRewardModel.insertMany(
				[
					...at.items.map(({ itemId, quantity }) => ({
						itemId,
						quantity,
						setId: made._id,
					})),
					{ itemId: title._id, quantity: 1, setId: made._id },
				],
				{ session }
			);
		});
		return true;
	} catch (error) {
		if (isDuplicateKeyError(error)) {
			return false;
		}
		throw error;
	}
}

export interface EnsureModePacksResult {
	created: string[];
	/** Store items or objectives the packs need and this database lacks. */
	missing: string[];
	/** Hidden because no server has a map of the mode. */
	parked: string[];
	/** Campaigns that got their picture later. */
	pictures: string[];
	/** Shown again because the mode is back. */
	unparked: string[];
}

interface SetRow {
	_id: Id;
	enabled: boolean;
	image?: string | null;
	parkedAt?: Date | null;
	seasonKey?: string | null;
}

/** Hides or shows a campaign with its mode. One staff switched off stays off. */
async function park(
	row: SetRow,
	pack: ModePack,
	at: Pick<MakeAt, "live" | "now">,
	out: EnsureModePacksResult
) {
	if (!at.live && row.enabled) {
		await ChallengeSetModel.updateOne(
			{ _id: row._id, enabled: true },
			{ $set: { enabled: false, parkedAt: at.now } }
		);
		out.parked.push(pack.key);
	} else if (at.live && row.parkedAt) {
		await ChallengeSetModel.updateOne(
			{ _id: row._id },
			{ $set: { enabled: true, parkedAt: null } }
		);
		out.unparked.push(pack.key);
	}
}

/** Gives a campaign without a picture the cover of its map, once there is one. */
async function fillPicture(
	row: SetRow,
	pack: ModePack,
	covers: MakeAt["covers"],
	out: EnsureModePacksResult
) {
	const image = row.image ? null : coverFor(covers, pack.pictureMap);
	if (image) {
		await ChallengeSetModel.updateOne(
			{ _id: row._id, image: { $in: [null, ""] } },
			{ $set: { image } }
		);
		out.pictures.push(pack.key);
	}
}

/**
 * Makes the campaigns that are missing, and hides or shows each one with its
 * mode. Safe to run at any time and from two servers at once: the set and step
 * keys are unique.
 */
export async function ensureModePacks(
	now = new Date(),
	inPlay?: PackInPlay
): Promise<EnsureModePacksResult> {
	const out: EnsureModePacksResult = {
		created: [],
		missing: [],
		parked: [],
		pictures: [],
		unparked: [],
	};
	const playing = inPlay ?? (await packsInPlay());
	if (!playing) {
		return out;
	}
	await ensureModeModules();
	const codes = [
		...new Set(MODE_PACKS.flatMap((p) => p.steps.map((s) => s.module))),
	];
	const [found, laws, rows, covers] = await Promise.all([
		rewardItems(REWARDS),
		LawModuleModel.find({ code: { $in: codes } }, { code: 1 }).lean(),
		ChallengeSetModel.find(
			{ seasonKey: { $in: MODE_PACKS.map((p) => p.key) } },
			{ enabled: 1, image: 1, parkedAt: 1, seasonKey: 1 }
		).lean<SetRow[]>(),
		mapCovers(),
	]);
	const modules = new Map(laws.map((law) => [law.code, law._id]));
	const items = "missing" in found ? [] : found.items;
	out.missing = [
		...("missing" in found ? found.missing : []),
		...codes.filter((code) => !modules.has(code)),
	];
	const byKey = new Map(rows.map((row) => [row.seasonKey, row]));
	for (const pack of MODE_PACKS) {
		const live = playing(pack);
		const row = byKey.get(pack.key);
		if (row) {
			// biome-ignore lint/performance/noAwaitInLoops: at most one small write per campaign
			await park(row, pack, { live, now }, out);
			await fillPicture(row, pack, covers, out);
			continue;
		}
		if (
			items.length > 0 &&
			pack.steps.every((step) => modules.has(step.module)) &&
			(await makePack(pack, { covers, items, live, modules, now }))
		) {
			out.created.push(pack.key);
		}
	}
	return out;
}
