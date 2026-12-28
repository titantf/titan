"use client";

import { useEffect, useState } from "react";

import { useMe } from "@/hooks/use-me";
import { useKeptDraft } from "@/hooks/use-session-draft";

import {
	designDraftKey,
	GUEST_DESIGN_KEY,
	handOverDesign,
	keptDesign,
} from "./design-draft";
import type { DesignState } from "./designer-state";

interface Designed {
	description: string;
	design: DesignState;
}

/**
 * Keeps the design until it is submitted: a refresh, Back or a sign-in shows
 * it again. Anyone may design without an account, so a visitor's design is
 * kept too, and goes to the account that signs in. `asked` is the kind in the
 * address. Returns `clear`.
 */
export function useDesignDraft(
	values: Designed,
	asked: string | null,
	restore: (values: Designed) => void
) {
	const { data: me } = useMe();
	const userId = me?.user.id;
	// A session that ends leaves the design with the account that made it.
	const [member, setMember] = useState(false);
	if (userId && !member) {
		setMember(true);
	}
	const guest = me === null && !member;

	// Before the draft of the account is read: effects run in this order.
	useEffect(() => {
		if (userId) {
			handOverDesign(() => sessionStorage, designDraftKey(userId));
		}
	}, [userId]);
	return useKeptDraft(
		guest ? GUEST_DESIGN_KEY : designDraftKey(userId),
		values,
		(kept) => restore({ ...kept, design: keptDesign(kept.design, asked) })
	);
}
