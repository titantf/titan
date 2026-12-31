"use client";

import type { BalanceListId } from "@hype/contracts/balance/lists";
import { useMemo } from "react";

import { useAccountValue } from "@/hooks/use-account-value";

import { type BalanceDraft, draftName, readDraft } from "./balance-draft";

/** The viewer's unsaved changes of a list, kept in this browser. */
export function useBalanceDraft(
	list: BalanceListId
): [BalanceDraft, (draft: BalanceDraft) => void] {
	const [stored, setStored] = useAccountValue(draftName(list));
	const draft = useMemo(() => readDraft(stored), [stored]);
	return [
		draft,
		(next) => setStored(next.edits.length === 0 ? null : JSON.stringify(next)),
	];
}
