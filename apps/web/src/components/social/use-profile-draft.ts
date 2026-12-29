"use client";

import type { SetStateAction } from "react";

import { useMe } from "@/hooks/use-me";
import { useSessionDraft } from "@/hooks/use-session-draft";
import { draftKey } from "@/lib/form-draft";

import type { ProfileDraft } from "./profile-form";

const NOTHING_TYPED: { draft: ProfileDraft | null } = { draft: null };

/**
 * What was typed in the profile form, kept in this tab until it is saved or
 * reset. Settings, "Edit profile" and the welcome screen share it.
 */
export function useProfileDraft() {
	const { data: me } = useMe();
	const [{ draft }, setKept] = useSessionDraft(
		draftKey("profile-draft", me?.user.id),
		NOTHING_TYPED
	);
	const setDraft = (next: SetStateAction<ProfileDraft | null>) =>
		setKept((now) => {
			const typed = typeof next === "function" ? next(now.draft) : next;
			// Everything typed was saved: nothing is left to keep.
			return typed && Object.keys(typed).length > 0
				? { draft: typed }
				: NOTHING_TYPED;
		});
	return [draft, setDraft] as const;
}
