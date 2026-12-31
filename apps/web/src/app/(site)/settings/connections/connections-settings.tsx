"use client";

import {
	CONTRIBUTOR_TITLE_LABELS,
	CONTRIBUTOR_TITLE_MODES,
	type ContributorTitleMode,
	contributorTitleMode,
	LINKED_ACCOUNT_NAMES,
	type LinkedAccountProvider,
} from "@hype/contracts/linked-accounts";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import { Switch } from "@hype/ui/components/switch";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useId } from "react";

import { ConfirmButton } from "@/components/core/confirm-button";
import {
	useLinkAccount,
	useLinkErrorToast,
} from "@/components/core/link-account";
import {
	OptionSelect,
	SettingRow,
	SettingsCard,
} from "@/components/core/setting-controls";
import type { Connections, LinkedAccount } from "@/components/core/types";
import { errorMessage } from "@/components/core/use-settings";
import { DiscordIcon, GitHubIcon } from "@/components/site/brand-icons";
import { QueryView } from "@/components/site/query-state";
import { SteamIcon } from "@/components/site/steam-sign-in-button";
import { ContributorBadge } from "@/components/social/contributor-badge";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/translate";
import { api } from "@/lib/api-client";
import { formatDate } from "@/lib/format";
import { instantView, useInstantSave } from "@/lib/instant-save";
import { toast } from "@/lib/toast";

import { DiscordChatRow } from "./discord-chat-row";
import { DiscordMessagesRow } from "./discord-messages-row";

const KEY = ["core", "connections"] as const;

const ICONS: Record<LinkedAccountProvider, ReactNode> = {
	discord: <DiscordIcon className="size-4" />,
	github: <GitHubIcon className="size-4" />,
};

/** What linking does, shown while the account is not linked. */
const HINTS: Record<LinkedAccountProvider, string> = {
	discord:
		"Use /rank, /link and /sharing with the bot on the community Discord server. Link Discord to get the Titan+ role. Messages you write in its chat channel then show your Titan player, which you can turn off here.",
	github:
		"Link GitHub to show it on your profile. Commits to a public titantf repository earn the Contributor badge.",
};

/** What disconnecting takes away, in the confirm dialog. */
const UNLINK_NOTES: Record<LinkedAccountProvider, string> = {
	discord:
		"The Discord bot stops knowing your titan.tf account, stops messaging you, your /sharing and chat choices are removed and the Titan+ role goes. You can connect again at any time.",
	github:
		"Your GitHub login leaves your profile and the Contributor badge is removed. You can connect again at any time.",
};

/** Layout only: a Steam account with nothing else linked, like most. Never shown. */
const SAMPLE_CONNECTIONS: Connections = {
	discord: null,
	discordEnabled: true,
	github: null,
	githubEnabled: true,
	steam: { linkedAt: null, steamId: "76561197984957085" },
};

function linkedText(
	t: Translate,
	provider: LinkedAccountProvider,
	account: LinkedAccount
) {
	const date = formatDate(account.linkedAt);
	if (account.username) {
		return t("Connected {date} as {name}.", { date, name: account.username });
	}
	return provider === "discord"
		? t(
				"Connected {date}. Disconnect and connect again to show your Discord username on your profile.",
				{ date }
			)
		: t("Connected {date}.", { date });
}

/** The Contributor line of the GitHub row. */
function ContributorStatus({
	github,
}: {
	github: NonNullable<Connections["github"]>;
}) {
	const t = useT();
	if (github.contributions.length > 0) {
		return (
			<span className="mt-1.5 flex flex-wrap items-center gap-2">
				<ContributorBadge contributor={{ repos: github.contributions }} label />
				<span>
					{github.contributions
						.map(({ commits: count, repo }) =>
							count === 1
								? t("{repo} ({count} commit)", { count, repo })
								: t("{repo} ({count} commits)", { count, repo })
						)
						.join(", ")}
				</span>
			</span>
		);
	}
	if (!github.syncedAt) {
		return (
			<span className="mt-1 block">
				{t("Checking your commits to titantf.")}
			</span>
		);
	}
	return (
		<span className="mt-1 block">
			{t(
				"No commits to a public titantf repository yet (checked {date}). Checked again every 6 hours.",
				{ date: formatDate(github.syncedAt) }
			)}
		</span>
	);
}

const TITLE_OPTIONS = CONTRIBUTOR_TITLE_MODES.map((value) => ({
	label: CONTRIBUTOR_TITLE_LABELS[value],
	value,
}));

/** What the saved choice means, in the toast. */
const TITLE_SAVED: Record<ContributorTitleMode, string> = {
	always: "You always wear the Contributor title",
	auto: "You wear the Contributor title when you hold no other title",
	off: "You don't wear the Contributor title",
};

const TITLE_VIEWS = [
	instantView<Connections, ContributorTitleMode>({
		queryKey: KEY,
		show: (data, contributorTitle) => ({
			...data,
			github: data.github && { ...data.github, contributorTitle },
		}),
	}),
];

/** Where a Contributor wears the title; a row only for a Contributor. */
function ContributorTitleRow({
	github,
}: {
	github: NonNullable<Connections["github"]>;
}) {
	const t = useT();
	const queryClient = useQueryClient();
	const save = useInstantSave<ContributorTitleMode, unknown>({
		failed: () => t("Contributor title was not changed"),
		onSaved: (_result, contributorTitle) => {
			toast.success(t(TITLE_SAVED[contributorTitle]));
		},
		refresh: () => {
			queryClient.invalidateQueries({ queryKey: KEY });
		},
		save: (contributorTitle) =>
			api.patch("/api/core/settings/connections/github", { contributorTitle }),
		scope: KEY,
		views: TITLE_VIEWS,
	});
	if (!github.contributor) {
		return null;
	}
	return (
		<SettingRow
			description={
				github.showOnProfile
					? t(
							"Your Contributor badge on your profile and beside your name in game chat."
						)
					: t("Your Contributor badge is hidden with your GitHub account.")
			}
			label={t("Contributor title")}
		>
			<OptionSelect
				aria-label={t("Contributor title")}
				className="min-w-64"
				onChange={(next) => save.mutate(contributorTitleMode(String(next)))}
				options={TITLE_OPTIONS.map((option) => ({
					...option,
					label: t(option.label),
				}))}
				value={github.contributorTitle}
			/>
		</SettingRow>
	);
}

interface Visibility {
	provider: LinkedAccountProvider;
	showOnProfile: boolean;
}

const VISIBILITY_VIEWS = [
	instantView<Connections, Visibility>({
		queryKey: KEY,
		show: (data, { provider, showOnProfile }) =>
			provider === "github"
				? { ...data, github: data.github && { ...data.github, showOnProfile } }
				: {
						...data,
						discord: data.discord && { ...data.discord, showOnProfile },
					},
	}),
];

function LinkedAccountRow({
	account,
	children,
	enabled,
	provider,
}: {
	account: LinkedAccount | null;
	children?: ReactNode;
	enabled: boolean;
	provider: LinkedAccountProvider;
}) {
	const t = useT();
	const queryClient = useQueryClient();
	const switchId = useId();
	const name = LINKED_ACCOUNT_NAMES[provider];
	const link = useLinkAccount(provider);
	const unlink = useMutation({
		mutationFn: () => api.delete(`/api/core/settings/connections/${provider}`),
		onError: (failure) => {
			toast.error(errorMessage(failure));
			// A lost answer may have disconnected it.
			queryClient.invalidateQueries({ queryKey: KEY });
		},
		onSuccess: () => {
			toast.success(t("{name} disconnected", { name }));
			queryClient.setQueryData<Connections>(
				KEY,
				(old) => old && { ...old, [provider]: null }
			);
			queryClient.invalidateQueries({ queryKey: KEY });
		},
	});
	const visibility = useInstantSave<Visibility, unknown>({
		failed: () => t("{title} was not changed", { title: name }),
		onSaved: (_result, { showOnProfile }) => {
			toast.success(
				showOnProfile
					? t("{name} is shown on your profile", { name })
					: t("{name} is hidden from your profile", { name })
			);
		},
		refresh: () => {
			queryClient.invalidateQueries({ queryKey: KEY });
		},
		save: ({ provider: which, showOnProfile }) =>
			api.patch(`/api/core/settings/connections/${which}`, {
				showOnProfile,
			}),
		scope: KEY,
		views: VISIBILITY_VIEWS,
	});
	// A provider without keys on this server has no row, unless already linked
	// (so it can still be disconnected).
	if (!(account || enabled)) {
		return null;
	}
	const canShow = Boolean(account?.username);
	return (
		<SettingRow
			description={
				<>
					{account ? linkedText(t, provider, account) : t(HINTS[provider])}
					{children}
				</>
			}
			label={
				<span className="inline-flex items-center gap-2">
					{ICONS[provider]} {name}
				</span>
			}
		>
			{account ? (
				<>
					<label
						className="flex items-center gap-2 text-muted-foreground text-xs"
						htmlFor={switchId}
					>
						<Switch
							checked={canShow && account.showOnProfile}
							disabled={!canShow}
							id={switchId}
							onCheckedChange={(showOnProfile) =>
								visibility.mutate({ provider, showOnProfile })
							}
						/>
						{t("Show on profile")}
					</label>
					<ConfirmButton
						busy={unlink.isPending}
						confirmLabel={t("Disconnect")}
						description={t(UNLINK_NOTES[provider])}
						destructive
						onConfirm={() => unlink.mutate()}
						title={t("Disconnect {name}?", { name })}
					>
						{t("Disconnect")}
					</ConfirmButton>
				</>
			) : (
				<Button
					busy={link.isPending}
					onClick={() => link.mutate()}
					size="sm"
					variant="outline"
				>
					{t("Connect")}
				</Button>
			)}
		</SettingRow>
	);
}

export function ConnectionsSettings() {
	const t = useT();
	useLinkErrorToast();
	const { data, error, isPending, refetch } = useQuery({
		queryFn: () => api.get<Connections>("/api/core/settings/connections"),
		queryKey: KEY,
	});
	return (
		<SettingsCard
			description={t(
				"Accounts linked to your titan.tf profile. Only the GitHub login and Discord username you choose to show appear on your profile, never an account ID."
			)}
			title={t("Connections")}
		>
			<QueryView
				data={data}
				error={error}
				errorTitle={t("Couldn't load your connections")}
				label={t("Loading your connections")}
				loading={isPending}
				onRetry={() => refetch()}
				sample={SAMPLE_CONNECTIONS}
			>
				{(value) => (
					<div className="divide-y">
						<SettingRow
							description={`${t("Steam is how you sign in and cannot be disconnected.")} ${value.steam.steamId ?? ""}`}
							label={
								<span className="inline-flex items-center gap-2">
									<SteamIcon className="size-4" /> Steam
								</span>
							}
						>
							<Badge variant="secondary">{t("Connected")}</Badge>
						</SettingRow>
						<LinkedAccountRow
							account={value.discord}
							enabled={value.discordEnabled}
							provider="discord"
						/>
						{value.discord ? (
							<>
								<DiscordChatRow discord={value.discord} queryKey={KEY} />
								<DiscordMessagesRow discord={value.discord} queryKey={KEY} />
							</>
						) : null}
						<LinkedAccountRow
							account={value.github}
							enabled={value.githubEnabled}
							provider="github"
						>
							{value.github ? (
								<ContributorStatus github={value.github} />
							) : null}
						</LinkedAccountRow>
						{value.github ? (
							<ContributorTitleRow github={value.github} />
						) : null}
					</div>
				)}
			</QueryView>
		</SettingsCard>
	);
}
