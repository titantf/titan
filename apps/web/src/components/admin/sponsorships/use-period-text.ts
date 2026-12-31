"use client";

import { SPONSORSHIP_PERIOD_RE } from "@hype/contracts/sponsorship-text";

import { useSearchText } from "@/components/admin/content/use-search-text";

/** The text of the Period box is a filter: a whole month, or no month. */
export const isPeriodFilter = (text: string): boolean =>
	text === "" || SPONSORSHIP_PERIOD_RE.test(text);

/**
 * The Period box, ahead of the address while typing. Firefox and Safari on a
 * computer have no month picker, so there "2026-12" comes in key by key: the
 * box keeps the half month and the list keeps its filter until it is whole
 * (#6201).
 */
export const usePeriodText = (
	committed: string,
	commit: (period: string) => void
) =>
	useSearchText(committed, (text) => {
		if (isPeriodFilter(text)) {
			commit(text);
		}
	});
