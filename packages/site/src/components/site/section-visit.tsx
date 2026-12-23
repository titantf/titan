"use client";

import type { NewsSection } from "@hype/contracts/whats-new";
import { createContext, type ReactNode, useContext } from "react";

import { NewMark } from "@/components/site/new-mark";
import { useSectionVisit } from "@/hooks/use-news";

const NewIds = createContext<ReadonlySet<string>>(new Set());

/**
 * The part of a page that shows a section's news (#1559): on screen it clears
 * the section's counter, and the lists inside know what was new. For lists
 * the page builds on the server or far from the hook; a list that is close
 * calls `useSectionVisit` itself.
 */
export function SectionVisit({
	children,
	section,
}: {
	children: ReactNode;
	section: NewsSection | null;
}) {
	return (
		<NewIds.Provider value={useSectionVisit(section)}>
			{children}
		</NewIds.Provider>
	);
}

/** The ids that were new when the surrounding `SectionVisit` opened. */
export const useNewIds = (): ReadonlySet<string> => useContext(NewIds);

/** "New" on the entry `id`, while the surrounding section has it as new. */
export function NewHere({ className, id }: { className?: string; id: string }) {
	return useNewIds().has(id) ? <NewMark className={className} /> : null;
}
