"use client";

import { useState } from "react";

import { useMe } from "@/hooks/use-me";
import { useSessionDraft } from "@/hooks/use-session-draft";
import { draftKey, draftVersion } from "@/lib/form-draft";

/**
 * What staff typed in the form of a new record, or of `record`, kept in this
 * tab for their account: Escape, a click beside the dialog or a refresh does
 * not lose it. An edit's draft belongs to what it started from, so it never
 * goes over what was saved since. Mount it when the form opens; Cancel and a
 * save call `clearDraft`. Never for a form with a secret or a file.
 */
export function useRecordDraft<T extends object>(
	form: string,
	record: number | string | undefined,
	startOf: () => T
) {
	const { data: me } = useMe();
	const [start] = useState(startOf);
	const [about] = useState(() =>
		record === undefined ? "new" : `${record}:${draftVersion(start)}`
	);
	const [draft, setDraft, clearDraft] = useSessionDraft(
		draftKey(form, me?.user.id, about),
		start
	);
	return { clearDraft, draft, setDraft, start };
}
