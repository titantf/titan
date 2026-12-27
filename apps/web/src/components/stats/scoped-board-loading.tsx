import type { ReactNode } from "react";

import { BoardLoading } from "@/components/stats/board-loading";
import { ScopeBarView } from "@/components/stats/board-scope-bar";
import { SAMPLE_SCOPE } from "@/components/stats/samples";

const NO_REGIONS = new Map<string, number>();

/** The scope switch of a board, with the regions that always have a chip. */
function LoadingScope({ basePath }: { basePath: string }) {
	return (
		<ScopeBarView
			basePath={basePath}
			countries={[]}
			regionPlayers={NO_REGIONS}
			scope={SAMPLE_SCOPE}
		/>
	);
}

/**
 * A board that is a header, a scope switch and a table. In a file of its own:
 * a page downloads its loading screen's scripts apart from its own, so a board
 * without the switch must not import it (web bundle budget, #966).
 */
export function ScopedBoardLoading({
	basePath,
	children,
	description,
	id,
	nav,
	title,
}: {
	basePath: string;
	/** What stands under the scope switch. */
	children: ReactNode;
	description: string;
	id: string;
	/** What stands above the scope switch. */
	nav?: ReactNode;
	title: string;
}) {
	return (
		<BoardLoading description={description} id={id} title={title}>
			{nav}
			<LoadingScope basePath={basePath} />
			{children}
		</BoardLoading>
	);
}
