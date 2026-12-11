"use client";

import { hasRole } from "@hype/auth/role-rank";

import { useQueryClient } from "@tanstack/react-query";

import { GAME_SECTIONS } from "@/components/core/options";
import {
	AutoSaveSection,
	SettingsSkeleton,
} from "@/components/core/setting-controls";
import type { SettingsResponse } from "@/components/core/types";
import {
	SETTINGS_QUERY_KEY,
	useSaveSettings,
	useSettings,
} from "@/components/core/use-settings";

/** Chat prefixes 21–25 are role-gated (legacy let anyone pick them). */
function prefixAllowed(value: number, data: SettingsResponse): boolean {
	switch (value) {
		case 21:
			return data.plus.active;
		case 22:
		case 23:
			return hasRole(data.role, "mod");
		case 24:
			return hasRole(data.role, "admin");
		case 25:
			return hasRole(data.role, "root");
		default:
			return true;
	}
}

export function GameSettings() {
	const { data, isPending } = useSettings();
	const queryClient = useQueryClient();
	const save = useSaveSettings("game", { silent: true });
	if (isPending || !data) {
		return <SettingsSkeleton rows={6} />;
	}
	const onChange = (key: string, value: boolean | number | string) => {
		// optimistic: reflect the change immediately, the mutation refetches after
		queryClient.setQueryData<SettingsResponse>(SETTINGS_QUERY_KEY, (prev) =>
			prev ? { ...prev, game: { ...prev.game, [key]: value } } : prev
		);
		save.mutate({ [key]: value });
	};
	return (
		<>
			<p className="text-muted-foreground text-sm">
				These settings are used by the game servers. You can also change them
				in-game by typing{" "}
				<code className="bg-muted rounded px-1 font-mono text-xs">
					!settings
				</code>{" "}
				in chat. Changes apply after reconnecting.
			</p>
			{GAME_SECTIONS.map((section) => (
				<AutoSaveSection
					isOptionDisabled={(key, value) =>
						key === "levelTiers" && !prefixAllowed(Number(value), data)
					}
					key={section.id}
					onChange={onChange}
					section={section}
					values={data.game}
				/>
			))}
		</>
	);
}
