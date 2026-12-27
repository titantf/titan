"use client";

import { useCallback } from "react";

import { useSavePlayerSettings } from "@/components/core/use-player-settings";
import { useLook } from "@/hooks/use-look";
import { useMe } from "@/hooks/use-me";
import { type Accent, accentToAccount } from "@/lib/accent";
import { type NavbarChoice, navbarToAccount } from "@/lib/navbar";

/**
 * Picks an accent: at once in this browser, and on the account when signed in,
 * so it follows the player to every device.
 */
export function useSetAccent() {
	const { data: me } = useMe();
	const { setLook } = useLook();
	const save = useSavePlayerSettings();
	const { mutate } = save;
	const signedIn = Boolean(me);
	const setAccent = useCallback(
		(accent: Accent) => {
			setLook({ accent });
			if (signedIn) {
				mutate({ accent: accentToAccount(accent) });
			}
		},
		[mutate, setLook, signedIn]
	);
	return { pending: save.isPending, setAccent };
}

/**
 * Picks the nav colour (null: the default nav), the same way: at once in this
 * browser, and on the account when signed in.
 */
export function useSetNavbar() {
	const { data: me } = useMe();
	const { setLook } = useLook();
	const save = useSavePlayerSettings();
	const { mutate } = save;
	const signedIn = Boolean(me);
	const setNavbar = useCallback(
		(navbar: NavbarChoice | null) => {
			setLook({ navbar });
			if (signedIn) {
				mutate(navbarToAccount(navbar));
			}
		},
		[mutate, setLook, signedIn]
	);
	return { pending: save.isPending, setNavbar };
}
