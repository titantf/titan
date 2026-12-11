// Normalised law filters of definitions. `filter` is backfilled from the legacy
// module parameters by a one-off script (ARCHITECTURE.md §11.3); until a row is
// backfilled it is derived here from its legacy columns, so the plugin always
// receives a valid `LawFilter`.
import type { LawFilter } from "@hype/game-contract";
import { LawFilterSchema, parseLegacyLawParameters } from "@hype/game-contract";

export interface LawSource {
	filter?: unknown;
	gamemode?: string | null;
	map?: string | null;
	parameters?: string | null;
}

export function filterOf(source: LawSource): LawFilter {
	if (source.filter !== null && source.filter !== undefined) {
		const parsed = LawFilterSchema.safeParse(source.filter);
		if (parsed.success) {
			return parsed.data;
		}
	}
	try {
		return parseLegacyLawParameters(
			source.parameters ?? "",
			source.map ?? "",
			source.gamemode ?? ""
		).filter;
	} catch {
		return { v: 1 } as LawFilter;
	}
}
