"use client";

import { type RefObject, useEffect, useState } from "react";

const LIT_ROW = '[cmdk-item][aria-selected="true"]';

/**
 * Scrolls the lit row into the list's view, with its heading when it is the
 * first of its group. cmdk does so itself, but where the list's owner holds
 * the lit row it runs too early and scrolls to the row before: Home and End
 * left the lit row far outside the list.
 */
export function showLitRow(root: ParentNode | null | undefined): void {
	const row = root?.querySelector(LIT_ROW);
	if (!row) {
		return;
	}
	if (row === row.parentElement?.firstElementChild) {
		row
			.closest("[cmdk-group]")
			?.querySelector("[cmdk-group-heading]")
			?.scrollIntoView({ block: "nearest" });
	}
	row.scrollIntoView({ block: "nearest" });
}

/**
 * The id of the row a cmdk list has lit, for the input's
 * `aria-activedescendant`. cmdk only keeps that id up to date for rows the
 * viewer moved to: a row lit by the list's owner, or one that went away with
 * new results, left a screen reader with the wrong row or none (#2172).
 */
export function useLitRow(
	input: RefObject<HTMLElement | null>
): string | undefined {
	const [id, setId] = useState<string | undefined>();
	useEffect(() => {
		const root = input.current?.closest("[cmdk-root]");
		if (!root) {
			return;
		}
		const read = () => setId(root.querySelector(LIT_ROW)?.id || undefined);
		read();
		const observer = new MutationObserver(read);
		observer.observe(root, {
			attributeFilter: ["aria-selected"],
			attributes: true,
			childList: true,
			subtree: true,
		});
		return () => observer.disconnect();
	}, [input]);
	return id;
}
