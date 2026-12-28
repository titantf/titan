"use client";

import { useMediaQuery } from "@hype/ui/hooks/use-media-query";
import { createContext, type ReactNode, useContext } from "react";

/** Below Tailwind's `lg`, where a page's side column goes under its main one. */
const STACKED = "not all and (min-width: 64rem)";

const ByButton = createContext(false);

/** Whether the list here loads its next page only from its button. */
export const useMoreByButton = () => useContext(ByButton);

/**
 * Around an endless list that has more of the page below it. A list that
 * loads on its own keeps pushing that part down as the reader scrolls to it,
 * so it can never be reached: here "Load more" is a button to press.
 * `whenStacked`: only where the side column sits under the list (phones and
 * upright tablets); beside the list, it goes on loading on its own.
 */
export function MoreByButton({
	children,
	whenStacked = false,
}: {
	children: ReactNode;
	whenStacked?: boolean;
}) {
	const stacked = useMediaQuery(STACKED);
	return (
		<ByButton.Provider value={stacked || !whenStacked}>
			{children}
		</ByButton.Provider>
	);
}
