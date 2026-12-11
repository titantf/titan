"use client";

import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ConfirmButton } from "@/components/core/confirm-button";
import { SettingRow, SettingsCard } from "@/components/core/setting-controls";
import type { Connections } from "@/components/core/types";
import { errorMessage } from "@/components/core/use-settings";
import { QueryView } from "@/components/site/query-state";
import { SteamIcon } from "@/components/site/steam-sign-in-button";
import { api } from "@/lib/api-client";
import { authClient } from "@/lib/auth-client";
import { formatDate } from "@/lib/format";
import { toast } from "@/lib/toast";

const KEY = ["core", "connections"] as const;

/** The Discord row's text while no Discord account is linked. */
const discordHint = (enabled: boolean) =>
	enabled
		? "Link Discord to use /rank, /link and /sharing with the bot on the community Discord server."
		: "Discord linking is not set up on this site.";
/** Layout only: a Steam account with Discord linked. Never shown. */
const SAMPLE_CONNECTIONS: Connections = {
	discord: {
		accountId: "123456789012345678",
		linkedAt: "2024-03-02T12:00:00.000Z",
	},
	discordEnabled: true,
	steam: { linkedAt: null, steamId: "76561197984957085" },
};

export function ConnectionsSettings() {
	const queryClient = useQueryClient();
	const { data, error, isPending, refetch } = useQuery({
		queryFn: () => api.get<Connections>("/api/core/settings/connections"),
		queryKey: KEY,
	});
	const link = useMutation({
		mutationFn: async () => {
			const result = await authClient.linkSocial({
				callbackURL: "/settings/connections",
				provider: "discord",
			});
			if (result.error) {
				throw new Error(result.error.message ?? "Could not connect Discord");
			}
		},
		onError: (failure) => toast.error(errorMessage(failure)),
	});
	const unlink = useMutation({
		mutationFn: () => api.delete("/api/core/settings/connections/discord"),
		onError: (failure) => toast.error(errorMessage(failure)),
		onSuccess: async () => {
			toast.success("Discord disconnected");
			await queryClient.invalidateQueries({ queryKey: KEY });
		},
	});
	return (
		<SettingsCard
			description="Accounts linked to your profile."
			title="Connections"
		>
			<QueryView
				data={data}
				error={error}
				errorTitle="Couldn't load your connections"
				label="Loading your connections"
				loading={isPending}
				onRetry={() => refetch()}
				sample={SAMPLE_CONNECTIONS}
			>
				{(value) => (
					<div className="divide-y">
						<SettingRow
							description={`Steam is how you sign in and cannot be disconnected. ${value.steam.steamId ?? ""}`}
							label={
								<span className="inline-flex items-center gap-2">
									<SteamIcon className="size-4" /> Steam
								</span>
							}
						>
							<Badge variant="secondary">Connected</Badge>
						</SettingRow>
						<SettingRow
							description={
								value.discord
									? `Connected ${formatDate(value.discord.linkedAt)} · ID ${value.discord.accountId}`
									: discordHint(value.discordEnabled)
							}
							label="Discord"
						>
							{value.discord ? (
								<ConfirmButton
									confirmLabel="Disconnect"
									destructive
									disabled={unlink.isPending}
									onConfirm={() => unlink.mutate()}
									title="Disconnect Discord?"
								>
									Disconnect
								</ConfirmButton>
							) : (
								<Button
									disabled={!value.discordEnabled || link.isPending}
									onClick={() => link.mutate()}
									size="sm"
									variant="outline"
								>
									{value.discordEnabled ? "Connect" : "Unavailable"}
								</Button>
							)}
						</SettingRow>
					</div>
				)}
			</QueryView>
		</SettingsCard>
	);
}
