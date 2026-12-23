"use client";

import type { StaffPosition } from "@hype/contracts/staff-applications";
import { useCallback, useEffect, useState } from "react";

const keyOf = (position: StaffPosition) => `titan:apply-draft:${position}`;

/**
 * Answers of the apply form, kept in this tab's session storage so leaving
 * the page and coming back (Back, Forward, a preview view switch, linking
 * Discord) keeps them.
 * `initial` (answers the server already knows) fills what the draft lacks.
 * `clear` drops the draft once the application is in.
 */
export function useApplicationDraft(
	position: StaffPosition,
	initial: Record<string, string>
) {
	const [values, setValues] = useState(initial);
	/** False until the saved draft is read, so it is not overwritten first. */
	const [restored, setRestored] = useState(false);

	useEffect(() => {
		try {
			const raw = sessionStorage.getItem(keyOf(position));
			const saved: unknown = raw ? JSON.parse(raw) : null;
			if (saved && typeof saved === "object") {
				const strings = Object.entries(saved).filter(
					(e): e is [string, string] => typeof e[1] === "string"
				);
				setValues((v) => ({ ...v, ...Object.fromEntries(strings) }));
			}
		} catch {
			// Storage blocked or a bad draft: start from the known answers.
		}
		setRestored(true);
	}, [position]);

	useEffect(() => {
		if (!restored) {
			return;
		}
		try {
			sessionStorage.setItem(keyOf(position), JSON.stringify(values));
		} catch {
			// Storage full or blocked: the form still works, only unsaved.
		}
	}, [position, restored, values]);

	const clear = useCallback(() => {
		try {
			sessionStorage.removeItem(keyOf(position));
		} catch {
			// Nothing to clear.
		}
	}, [position]);

	return [values, setValues, clear] as const;
}
