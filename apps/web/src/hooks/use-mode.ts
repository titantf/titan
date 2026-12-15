"use client";

import { useTheme } from "next-themes";
import { useCallback, useSyncExternalStore } from "react";

import { useSaveSettings } from "@/components/core/use-settings";
import { applyLook, readLook, useLook } from "@/hooks/use-look";
import { useMe } from "@/hooks/use-me";
import { type ModeId, modeOf, rememberAccountMode, settle } from "@/lib/mode";

const noop = () => () => undefined;

/**
 * The Appearance mode (lib/mode.ts) and its picker, shared by every theme
 * switch so they all agree on which one is on. A pick changes the theme and
 * the depth at once; signed in, it is saved on the account too. Signed out,
 * next-themes keeps the theme in localStorage and the depth stays in the
 * look cookie, on this device. `current` is null until mount (next-themes
 * only knows the theme in the browser).
 */
export function useMode() {
	const { theme, setTheme } = useTheme();
	const { look } = useLook();
	const { data: me } = useMe();
	const save = useSaveSettings("customization", { silent: true });
	const { mutate } = save;
	const signedIn = Boolean(me);
	const mounted = useSyncExternalStore<boolean>(
		noop,
		() => true,
		() => false
	);
	const pick = useCallback(
		(id: ModeId, { keepDepth = false }: { keepDepth?: boolean } = {}) => {
			const current = readLook();
			const next = settle(id, current.depth, keepDepth);
			setTheme(next.theme);
			if (next.depth !== current.depth) {
				applyLook({ ...current, depth: next.depth });
			}
			if (signedIn) {
				rememberAccountMode(next.dark);
				mutate({ dark: next.dark });
			}
		},
		[mutate, setTheme, signedIn]
	);
	return {
		current: mounted ? modeOf(theme, look.depth) : null,
		pending: save.isPending,
		pick,
	};
}
