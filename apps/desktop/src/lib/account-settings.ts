// The settings Rust keeps on the player's titan.tf account
// (src-tauri/src/account_settings.rs): theme, auto-update, launch options.
// The theme is also in this window's storage, so that it is right before the
// first paint (theme.ts); once Rust has one, that one counts.
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef } from "react";
import { toast } from "sonner";

import { keys, useEvent, useSettings } from "./queries";
import { call, errorMessage } from "./tauri";
import { setTheme, storedTheme, type Theme, themeOf } from "./theme";
import type { PcSetting, Settings } from "./types";

/** Mount once at the app root: what changed on titan.tf shows here. */
export function useAccountSettings() {
	const client = useQueryClient();
	const store = useCallback(
		(next: Settings) => client.setQueryData<Settings>(keys.settings, next),
		[client]
	);
	useEvent("settings://changed", store);

	const { data } = useSettings();
	const loaded = data !== undefined;
	const appearance = data?.appearance;
	const carried = useRef<boolean>(false);
	useEffect(() => {
		if (appearance) {
			setTheme(themeOf(appearance));
			return;
		}
		// A theme picked before it was a setting: Rust takes it over once.
		const local = storedTheme();
		if (loaded && local && !carried.current) {
			carried.current = true;
			call("update_settings", { patch: { localAppearance: local } })
				.then(store)
				.catch(() => undefined);
		}
	}, [appearance, loaded, store]);
}

/** Counts the picks: only the answer to the last one is shown. */
let picks = 0;

/** Picks a theme: shown at once, then saved. */
export function useChooseTheme() {
	const client = useQueryClient();
	return useCallback(
		(next: Theme) => {
			setTheme(next);
			const saved = client.getQueryData<Settings>(keys.settings)?.appearance;
			if (saved && themeOf(saved) === next) {
				// Already so: lights out on the website stays lights out.
				return;
			}
			client.setQueryData<Settings>(keys.settings, (prev) =>
				prev ? { ...prev, appearance: next } : prev
			);
			picks += 1;
			const pick = picks;
			call("update_settings", { patch: { appearance: next } })
				.then(({ appearance }) => {
					// An older value from titan.tf can come in while this was on its
					// way. The pick is what is saved, so it is what shows.
					if (pick === picks) {
						client.setQueryData<Settings>(keys.settings, (prev) =>
							prev ? { ...prev, appearance } : prev
						);
					}
				})
				.catch((error: unknown) => {
					toast.error(errorMessage(error));
					// Not saved: show the theme that is, so the same pick works again.
					if (pick === picks) {
						client.invalidateQueries({ queryKey: keys.settings });
					}
				});
		},
		[client]
	);
}

/** `thisPcOnly` with `key` in it or not. */
export function keepOnPc(
	current: readonly PcSetting[] | undefined,
	key: PcSetting,
	keep: boolean
): PcSetting[] {
	const others = (current ?? []).filter((k) => k !== key);
	return keep ? [...others, key] : others;
}
