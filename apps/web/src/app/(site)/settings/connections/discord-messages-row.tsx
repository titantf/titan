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

/** Whether the bot may message the player; a row only with Discord linked. */
export function DiscordMessagesRow({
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
		failed: () => t("Discord messages were not changed"),
		onSaved: (_result, messageMe) => {
			toast.success(
				messageMe
					? t("Titan may message you on Discord")
					: t("Titan no longer messages you on Discord")
			);
		},
		refresh: () => {
			queryClient.invalidateQueries({ queryKey });
		},
		save: (messageMe) =>
			api.patch("/api/core/settings/connections/discord", { messageMe }),
		scope: queryKey,
		views: [
			instantView<Connections, boolean>({
				queryKey,
				show: (data, messageMe) => ({
					...data,
					discord: data.discord && { ...data.discord, messageMe },
				}),
			}),
		],
	});
	return (
		<SettingRow
			description={t(
				"The bot sends you a guild invite with Accept and Decline buttons. It can only reach you if you are on the community Discord server or added the bot to your account."
			)}
			id="setting-discord-messages"
			inline
			label={
				<label htmlFor={switchId}>{t("Titan may message me on Discord")}</label>
			}
		>
			<Switch
				checked={discord.messageMe}
				id={switchId}
				onCheckedChange={(next) => save.mutate(next)}
			/>
		</SettingRow>
	);
}
