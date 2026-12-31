import type { ReactNode } from "react";

import { FirstContracts } from "./first-contracts";
import { SECTION_TITLE, sectionOf } from "./hub-sections";
import type { HubContract } from "./types";

/** Contracts of one part shown before "Show all". */
const SHOWN = 6;

/**
 * Everything that is over on a tab, dimmed, each with when: what was done,
 * then what ended without pay (given up, or out of time).
 */
export function CompletedContracts({
	children,
	list,
	nowMs,
}: {
	/** Draws the cards of the contracts it gets; `part` is their heading. */
	children: (list: HubContract[], part: string) => ReactNode;
	list: HubContract[];
	nowMs: number;
}) {
	const ended = list.filter((c) => sectionOf(c, nowMs) === "ended");
	const completed = list.filter((c) => !ended.includes(c));
	return (
		<>
			<Part list={completed} part="completed">
				{children}
			</Part>
			<Part list={ended} part="ended">
				{children}
			</Part>
		</>
	);
}

function Part({
	children,
	list,
	part,
}: {
	children: (list: HubContract[], part: string) => ReactNode;
	list: HubContract[];
	part: "completed" | "ended";
}) {
	if (list.length === 0) {
		return null;
	}
	const id = `${part}-contracts`;
	const title = SECTION_TITLE[part];
	return (
		<section aria-labelledby={id}>
			<h2
				className="mb-4 rounded-2xl bg-tint px-4 py-3 text-center font-display font-extrabold text-xl uppercase leading-none"
				id={id}
			>
				{title}
			</h2>
			<FirstContracts first={SHOWN} list={list}>
				{(shown) => children(shown, title)}
			</FirstContracts>
		</section>
	);
}
