"use client";

import { Switch } from "@hype/ui/components/switch";
import { useQueryClient } from "@tanstack/react-query";
import { useId } from "react";

import { SettingRow } from "@/components/core/setting-controls";
import type { Connections } from "@/components/core/types";
import { useT } from "@/i18n/provider";
import { api } from "@/lib/api-client";
import { instantView, useInstantSave } from "@/lib/instant-save";
import { toast } from "@/lib/toast";

/** Who the player is in chat when they write in Discord; only with it linked. */
export function DiscordChatRow({
	discord,
	queryKey,
}: {
	discord: NonNullable<Connections["discord"]>;
	queryKey: readonly string[];
}) {
	const t = useT();
	const queryClient = useQueryClient();
	const switchId = useId();
	const save = useInstantSave<boolean, unknown>({
		failed: () => t("Your name in chat was not changed"),
		onSaved: (_result, showInChat) => {
			toast.success(
				showInChat
					? t("Your new Discord messages show your Titan player")
					: t("Your new Discord messages show your Discord name")
			);
		},
		refresh: () => {
			queryClient.invalidateQueries({ queryKey });
		},
		save: (showInChat) =>
			api.patch("/api/core/settings/connections/discord", { showInChat }),
		scope: queryKey,
		views: [
			instantView<Connections, boolean>({
				queryKey,
				show: (data, showInChat) => ({
					...data,
					discord: data.discord && { ...data.discord, showInChat },
				}),
			}),
		],
	});
	return (
		<SettingRow
			description={t(
				"On messages you write in our Discord chat channel, in game and on the website. When off, or with a private profile, they show your Discord name and username."
			)}
			id="setting-discord-chat"
			inline
			label={
				<label htmlFor={switchId}>
					{t("Show me as my Titan player in chat")}
				</label>
			}
		>
			<Switch
				checked={discord.showInChat}
				id={switchId}
				onCheckedChange={(next) => save.mutate(next)}
			/>
		</SettingRow>
	);
}
