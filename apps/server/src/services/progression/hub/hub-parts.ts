// Pieces every part of the contracts hub shares: Titan Law rules in the
// hub's shape (module, class, public description), rewards in the hub's shape
// (only what is really paid, credits in cents, item pictures), the next
// restock and ISO times.
import type {
	HubReward,
	LawFilter,
	LawRule,
} from "@hype/contracts/contracts-hub";
import { LawModuleModel, StoreItemModel } from "@hype/db";
import type { RewardView } from "@hype/game-contract";
import { lawModuleClass } from "@hype/game-contract";

export const isoOf = (d: Date | null | undefined): string | null =>
	d ? d.toISOString() : null;

/** Public descriptions of Titan Law modules by code (the LAW modules page). */
export async function moduleDescriptions(
	codes: readonly string[]
): Promise<Map<string, string>> {
	const wanted = [...new Set(codes.filter(Boolean))];
	if (wanted.length === 0) {
		return new Map();
	}
	const rows = await LawModuleModel.find(
		{ code: { $in: wanted } },
		{ code: 1, description: 1 }
	).lean();
	return new Map(rows.map((r) => [r.code, r.description ?? ""]));
}

export function ruleOf(
	module: string,
	filter: unknown,
	descriptions: Map<string, string>
): LawRule {
	return {
		filter:
			filter !== null && typeof filter === "object"
				? (filter as LawFilter)
				: null,
		module,
		moduleClass: lawModuleClass(module),
		moduleDescription: descriptions.get(module) ?? "",
	};
}

/** Pictures of the store items among `views` (by store item id). */
export async function itemImages(
	views: readonly RewardView[]
): Promise<Map<string, string>> {
	const ids = [
		...new Set(
			views.flatMap((v) => (v.kind === "item" && v.itemId ? [v.itemId] : []))
		),
	];
	if (ids.length === 0) {
		return new Map();
	}
	const rows = await StoreItemModel.find(
		{ _id: { $in: ids } },
		{ image: 1 }
	).lean<{ _id: unknown; image?: string }[]>();
	return new Map(rows.map((r) => [String(r._id), r.image ?? ""]));
}

/**
 * A contract reward as the hub shows it. Display-only rows and tokens are
 * left out: the turn-in never pays them (`toKernelReward`). Credits rows
 * count dollars, the hub counts cents.
 */
export function hubRewardOf(
	view: RewardView,
	images: Map<string, string>
): HubReward | null {
	const amount = Math.max(0, Math.floor(view.quantity));
	if (amount <= 0) {
		return null;
	}
	switch (view.kind) {
		case "credits":
			return { amount: amount * 100, kind: "credits" };
		case "xp":
		case "gems":
		case "battlepassXp":
		case "luckycoins":
			return { amount, kind: view.kind };
		case "item":
			return {
				amount,
				item: {
					image: images.get(view.itemId ?? "") ?? "",
					name: view.name,
					quality: view.quality,
				},
				kind: "item",
			};
		default:
			return null;
	}
}

export const hubRewardsOf = (
	views: readonly RewardView[],
	images: Map<string, string>
): HubReward[] =>
	views.flatMap((v) => {
		const reward = hubRewardOf(v, images);
		return reward ? [reward] : [];
	});

/**
 * When the contract board restocks next: the `restock-contracts` job runs
 * daily at 00:00 UTC (`jobs/pkg-progression.ts`; a hub test pins the
 * schedule to this).
 */
export function nextRestockAt(now: Date): Date {
	const next = new Date(now);
	next.setUTCHours(24, 0, 0, 0);
	return next;
}
