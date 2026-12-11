// Staff read-only list of Chemistry Set runs (active, completed, abandoned).
import type {
	ChemistryAdminRow,
	ChemistryStatus,
} from "@hype/contracts/chemistry";
import type { ChemistryRarity } from "@hype/contracts/chemistry-rules";
import {
	ChemistrySetProgressModel,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";

import { toItemDefView } from "../inventory/catalog";
import type { StoreItemDoc } from "../inventory/items";
import type { ProgressDoc } from "./views";

interface AdminRun extends ProgressDoc {
	abandonedAt?: Date | null;
	steamId?: string | null;
}

export interface AdminListQuery {
	limit: number;
	page: number;
	status: ChemistryStatus | "all";
}

export async function listRuns({ limit, page, status }: AdminListQuery) {
	const filter = status === "all" ? {} : { status };
	const [total, runs] = await Promise.all([
		ChemistrySetProgressModel.countDocuments(filter),
		ChemistrySetProgressModel.find(filter)
			.sort({ _id: -1 })
			.skip((page - 1) * limit)
			.limit(limit)
			.lean<AdminRun[]>(),
	]);
	const [defs, profiles] = await Promise.all([
		StoreItemModel.find({
			_id: { $in: [...new Set(runs.map((r) => String(r.targetItemId)))] },
		}).lean<StoreItemDoc[]>(),
		ProfileModel.find({
			userId: { $in: [...new Set(runs.map((r) => String(r.userId)))] },
		})
			.select({ name: 1, steamId: 1, userId: 1 })
			.lean(),
	]);
	const defById = new Map(defs.map((d) => [String(d._id), d]));
	const profileByUser = new Map(profiles.map((p) => [String(p.userId), p]));
	const items: ChemistryAdminRow[] = [];
	for (const run of runs) {
		const target = defById.get(String(run.targetItemId));
		if (!target) {
			continue;
		}
		const profile = profileByUser.get(String(run.userId));
		items.push({
			added: run.added,
			endedAt: (run.completedAt ?? run.abandonedAt)?.toISOString() ?? null,
			id: String(run._id),
			needed: run.needed,
			player: {
				name: profile?.name ?? "Unknown player",
				steamId: profile?.steamId ?? run.steamId ?? "",
			},
			rarity: run.rarity as ChemistryRarity,
			startedAt: (run.startedAt ?? new Date(0)).toISOString(),
			status: run.status as ChemistryStatus,
			target: toItemDefView(target),
		});
	}
	return {
		items,
		limit,
		page,
		pages: Math.max(1, Math.ceil(total / limit)),
		total,
	};
}
