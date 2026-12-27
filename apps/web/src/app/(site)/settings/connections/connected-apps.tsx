"use client";

import type { ConnectedAppList } from "@hype/contracts/oauth-apps";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { ConfirmButton } from "@/components/core/confirm-button";
import { SettingRow, SettingsCard } from "@/components/core/setting-controls";
import { errorMessage } from "@/components/core/use-settings";
import { QueryView } from "@/components/site/query-state";
import { useT } from "@/i18n/provider";
import { api } from "@/lib/api-client";
import { formatDate } from "@/lib/format";
import { toast } from "@/lib/toast";

type App = ConnectedAppList["apps"][number];

const KEY = ["oauth-apps", "connected"] as const;

/** Layout only: no connected app, like most accounts. Never shown. */
const SAMPLE: ConnectedAppList = { apps: [] };

function AppRow({ app }: { app: App }) {
	const t = useT();
	const queryClient = useQueryClient();
	const disconnect = useMutation({
		mutationFn: () => api.delete(`/api/oauth-apps/connected/${app.clientId}`),
		onError: (error) => toast.error(errorMessage(error)),
		onSettled: () => {
			queryClient.invalidateQueries({ queryKey: KEY });
		},
		onSuccess: () => {
			toast.success(t("Stopped sharing with {name}", { name: app.name }));
			queryClient.setQueryData<ConnectedAppList>(
				KEY,
				(old) =>
					old && {
						...old,
						apps: old.apps.filter(({ clientId }) => clientId !== app.clientId),
					}
			);
		},
	});
	const since = { date: formatDate(app.connectedAt) };
	return (
		<SettingRow
			description={
				<>
					{app.sharesProfile
						? t("Reads your Steam ID, name and avatar since {date}.", since)
						: t("Reads your Steam ID since {date}.", since)}{" "}
					<a
						className="break-all underline underline-offset-4"
						href={app.website}
						rel="noopener noreferrer nofollow"
						target="_blank"
					>
						{app.website}
					</a>
				</>
			}
			label={<span className="min-w-0 break-words">{app.name}</span>}
		>
			<ConfirmButton
				busy={disconnect.isPending}
				confirmLabel={t("Stop sharing")}
				description={t(
					"It can't read anything about you any more, and has to ask again before you can sign in to it with Titan. It keeps what it already received."
				)}
				destructive
				onConfirm={() => disconnect.mutate()}
				title={t("Stop sharing with {name}?", { name: app.name })}
			>
				{t("Stop sharing")}
			</ConfirmButton>
		</SettingRow>
	);
}

/** The sites this player signed in to with Titan (#539). */
export function ConnectedApps() {
	const t = useT();
	const { data, error, isPending, refetch } = useQuery({
		queryFn: () => api.get<ConnectedAppList>("/api/oauth-apps/connected"),
		queryKey: KEY,
	});
	return (
		<SettingsCard
			description={t(
				"Other sites and apps you signed in to with Titan. They never get your email and can't do anything in your name."
			)}
			id="connected-apps"
			title={t("Connected apps")}
		>
			<QueryView
				data={data}
				error={error}
				errorTitle={t("Couldn't load your connected apps")}
				label={t("Loading your connected apps")}
				loading={isPending}
				onRetry={() => refetch()}
				sample={SAMPLE}
			>
				{(value) =>
					value.apps.length === 0 ? (
						<p className="py-2 text-muted-foreground text-sm">
							{t("You have not signed in to another site with Titan.")}
						</p>
					) : (
						<div className="divide-y">
							{value.apps.map((app) => (
								<AppRow app={app} key={app.clientId} />
							))}
						</div>
					)
				}
			</QueryView>
		</SettingsCard>
	);
}
