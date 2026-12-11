// Server-side read of a player leaderboard in the scope its URL asks for.
// Shared by the four board pages (and their metadata), so `?region=` and
// `?country=` mean the same on every board. Not a client module.
import type {
	BoardScope,
	BoardScopeQuery,
} from "@hype/contracts/stats-regions";

import { apiGetPublicForPage } from "@/lib/api";

import { readBoardScope, scopeSuffix } from "./board-scope";

/** `searchParams` of a board page. */
export type ScopeSearchParams = Promise<{
	country?: string | string[];
	region?: string | string[];
}>;

export interface LoadedBoard<Board> {
	data: Board;
	/** The scope as it goes back into links (`{}` on the Global board). */
	query: BoardScopeQuery;
	/** " in Southeast Asia" / " in Singapore" / "" (Global). */
	where: string;
}

/**
 * The board at `path` (a public, cached API read) for the page's scope. The
 * page and its `generateMetadata` ask for the same URL, so it is one request.
 */
export async function loadBoard<Board extends { scope: BoardScope }>(
	path: string,
	searchParams: ScopeSearchParams,
	extra: Record<string, number> = {}
): Promise<LoadedBoard<Board>> {
	const query = readBoardScope(await searchParams);
	const data = await apiGetPublicForPage<Board>(path, { ...extra, ...query });
	return { data, query, where: scopeSuffix(data.scope) };
}
