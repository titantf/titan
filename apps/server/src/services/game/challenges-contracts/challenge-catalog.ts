// `GET /challenges/catalog`: the enabled challenge categories and sets.
import { compareStepNames } from "@hype/contracts/step-order";
import { ChallengeCategoryModel, ChallengeSetModel } from "@hype/db";
import type { ChallengeCatalog } from "@hype/game-contract";

let catalogCache: { at: number; body: ChallengeCatalog } | null = null;
const CATALOG_TTL_MS = 60_000;

export function clearCatalogCache(): void {
	catalogCache = null;
}

/** Enabled categories and sets (legacy menu.sp category/set queries). */
export async function challengeCatalog(): Promise<ChallengeCatalog> {
	if (catalogCache && Date.now() - catalogCache.at < CATALOG_TTL_MS) {
		return catalogCache.body;
	}
	const [categories, sets] = await Promise.all([
		ChallengeCategoryModel.find(
			{ enabled: true },
			{ description: 1, name: 1 }
		).lean(),
		ChallengeSetModel.find(
			{ enabled: true },
			{ categoryId: 1, description: 1, name: 1 }
		).lean(),
	]);
	const byName = <T extends { _id: unknown; name: string }>(a: T, b: T) =>
		a.name.localeCompare(b.name) || String(a._id).localeCompare(String(b._id));
	const byReading = (a: (typeof sets)[number], b: (typeof sets)[number]) =>
		compareStepNames(a.name, b.name) ||
		String(a._id).localeCompare(String(b._id));
	const body: ChallengeCatalog = {
		categories: categories.sort(byName).map((c) => ({
			description: c.description ?? "",
			id: String(c._id),
			name: c.name,
		})),
		// "Ep 2" before "Ep 10".
		sets: sets.sort(byReading).map((s) => ({
			categoryId: String(s.categoryId),
			description: s.description ?? "",
			id: String(s._id),
			name: s.name,
		})),
	};
	catalogCache = { at: Date.now(), body };
	return body;
}
