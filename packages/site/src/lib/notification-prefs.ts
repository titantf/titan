"use client";

// The account's notification settings (#1532), shared by the settings page and
// the switches that stand beside what they are about (the Storm reminder,
// #1973): one cached copy, so both always show the same.
import type {
	NotificationPreferences,
	PushCategory,
} from "@hype/contracts/push";
import { useQuery } from "@tanstack/react-query";

import { api } from "@/lib/api-client";
import { instantView, useInstantSave } from "@/lib/instant-save";

const PATH = "/api/core/settings/notifications";
/** Under the settings' own key (components/core/use-settings.ts). */
const PREFS_QUERY_KEY = ["core", "settings", "notifications"] as const;

export type NotificationFlag =
	| "eventReminders"
	| "guildGiveaways"
	| "launcher"
	| "launcherQuietInGame"
	| "newVotes"
	| "push"
	| "showPrivateText"
	| "stormReminders"
	| "voteResults"
	| "wishlistBack"
	| "wishlistSale";

export type NotificationPrefsPatch = Partial<
	Pick<NotificationPreferences, NotificationFlag>
> & {
	categories?: Partial<Record<PushCategory, boolean>>;
};

/** The saved settings with the change being saved on top. */
const withPatch = (
	prefs: NotificationPreferences,
	patch: NotificationPrefsPatch
): NotificationPreferences => ({
	...prefs,
	...patch,
	categories: { ...prefs.categories, ...patch.categories },
});

const VIEWS = [
	instantView<
		NotificationPreferences,
		NotificationPrefsPatch,
		NotificationPreferences
	>({
		queryKey: PREFS_QUERY_KEY,
		saved: (_prefs, _patch, next) => next,
		show: withPatch,
	}),
];

/** `enabled: false` for a signed-out visitor, who has none. */
export function useNotificationPrefs({
	enabled = true,
}: {
	enabled?: boolean;
} = {}) {
	return useQuery({
		enabled,
		queryFn: () => api.get<NotificationPreferences>(PATH),
		queryKey: PREFS_QUERY_KEY,
	});
}

/** Shows the change at once and saves it. */
export function useSaveNotificationPrefs(
	failed = "Notification setting was not changed"
) {
	return useInstantSave<NotificationPrefsPatch, NotificationPreferences>({
		failed: () => failed,
		// The answer holds every choice.
		refresh: () => undefined,
		save: (patch) => api.patch<NotificationPreferences>(PATH, patch),
		scope: PREFS_QUERY_KEY,
		views: VIEWS,
	});
}
