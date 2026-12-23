"use client";

import { Button, buttonVariants } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { RefreshCwIcon } from "lucide-react";
import Link from "next/link";
import { OpenGiftsSetting } from "@/components/commerce/exchange/open-gifts-setting";
import { ConfirmButton } from "@/components/core/confirm-button";
import { CopyButton } from "@/components/core/copy-button";
import {
	PlayerSettingRow,
	SaveNote,
} from "@/components/core/player-setting-rows";
import {
	SettingRow,
	SettingsCard,
	SettingsSkeleton,
} from "@/components/core/setting-controls";
import { SteamTradeUrlForm } from "@/components/core/steam-trade-url-form";
import {
	TRADE_URL_KEY,
	titanTradeUrl,
	useTradeUrl,
} from "@/components/core/titan-trade-url";
import type { SettingsResponse } from "@/components/core/types";
import {
	usePlayerSettings,
	useSavePlayerSettings,
} from "@/components/core/use-player-settings";
import {
	errorMessage,
	SETTINGS_QUERY_KEY,
	useSettings,
} from "@/components/core/use-settings";
import { QueryError } from "@/components/site/query-state";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { useInGame } from "@/hooks/use-in-game";
import { api } from "@/lib/api-client";
import { needsFullSignIn } from "@/lib/full-sign-in";
import { patchOf, sentenceLabel, settingsIn } from "@/lib/player-settings";
import { SETTING_NOTES } from "@/lib/settings-index";
import { toast } from "@/lib/toast";
import { BadgesCard } from "./badge-settings";

import { BlockedPlayersList } from "./blocked-players";
import { FeedCard } from "./feed-settings";

const PRIVACY_SETTINGS = settingsIn("privacy");
const PRIVACY_KEYS = PRIVACY_SETTINGS.map(({ key }) => key);

export function PrivacySettings() {
	return (
		<>
			<TradingSettings />
			<SettingsCard
				description="They can't follow you, reply to you, mention you or send you gifts or trade offers, and you don't see their posts, comments or chat messages."
				id="blocked-players"
				title="Blocked players"
			>
				<BlockedPlayersList />
			</SettingsCard>
		</>
	);
}

function TradingSettings() {
	const { data, error, isPending, refetch } = useSettings();
	if (isPending) {
		return <SettingsSkeleton rows={2} />;
	}
	if (!data) {
		return (
			<QueryError
				error={error}
				onRetry={refetch}
				title="Couldn't load your settings"
			/>
		);
	}
	return (
		<>
			<TradingCard data={data} />
			<WebsiteCard />
			<FeedCard />
			<BadgesCard steamId={data.identity.steamId} />
		</>
	);
}

function TradingCard({ data }: { data: SettingsResponse }) {
	const queryClient = useQueryClient();
	const regenerate = useMutation({
		mutationFn: () =>
			api.post<{ tradeSecret: string }>("/api/core/settings/trade-secret"),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: async () => {
			toast.success("New trade URL generated — the old one no longer works");
			await Promise.all([
				queryClient.invalidateQueries({ queryKey: SETTINGS_QUERY_KEY }),
				queryClient.invalidateQueries({ queryKey: TRADE_URL_KEY }),
			]);
		},
	});
	const origin = typeof window === "undefined" ? "" : window.location.origin;
	const link = useTradeUrl();
	const url = link.data ? titanTradeUrl(origin, link.data) : "";
	// Both links are secrets: in game they need the normal sign-in (#1561),
	// with one button for the two.
	const inGame = useInGame();
	const fullSignIn = inGame || needsFullSignIn(link.error);
	return (
		<SettingsCard
			description="Used for trade offers on the site and the gems exchange."
			id="trading"
			title="Trading"
		>
			{fullSignIn ? null : <SteamTradeUrlForm saved={data.privacy.tradeUrl} />}
			<SettingRow
				description="Anyone with this link can send you Titan trade offers. Regenerating invalidates the previous link."
				id="setting-titan-trade-url"
				label={fullSignIn ? "Titan and Steam trade URL" : "Titan trade URL"}
			>
				{url ? (
					<>
						<span className="max-w-56 truncate font-mono text-muted-foreground text-xs">
							{url}
						</span>
						<CopyButton label="Copy trade URL" value={url} />
					</>
				) : null}
				{link.isPending && !fullSignIn ? (
					<Skeleton className="h-5 w-40" />
				) : null}
				{link.error && !(url || fullSignIn) ? (
					<Button onClick={() => link.refetch()} size="sm" variant="ghost">
						Couldn't load it. Retry
					</Button>
				) : null}
				{fullSignIn ? (
					<SteamSignInButton limited />
				) : (
					<ConfirmButton
						confirmLabel="Regenerate"
						description="Your current Titan trade URL will stop working immediately. This cannot be undone."
						destructive
						disabled={regenerate.isPending}
						onConfirm={() => regenerate.mutate()}
						title="Regenerate trade URL?"
					>
						<RefreshCwIcon />
						Regenerate
					</ConfirmButton>
				)}
			</SettingRow>
			<OpenGiftsSetting />
		</SettingsCard>
	);
}

function WebsiteCard() {
	const { data, error, isPending, refetch } = usePlayerSettings({
		onFocus: true,
	});
	const save = useSavePlayerSettings();
	if (isPending) {
		return <SettingsSkeleton rows={1} />;
	}
	if (!data) {
		return (
			<QueryError
				error={error}
				onRetry={refetch}
				title="Couldn't load your privacy settings"
			/>
		);
	}
	return (
		<SettingsCard
			action={<SaveNote keys={PRIVACY_KEYS} />}
			id="website"
			title="Website"
		>
			{PRIVACY_SETTINGS.map((setting) => (
				<PlayerSettingRow
					description={SETTING_NOTES[setting.key]}
					key={setting.key}
					label={sentenceLabel(setting.label)}
					locked={data.lockedSettings.includes(setting.key)}
					lockedOptions={data.lockedOptions[setting.key]}
					onChange={(value, onSaved) =>
						save.mutate(patchOf(setting.key, value), { onSuccess: onSaved })
					}
					setting={setting}
					value={data.values[setting.key]}
				/>
			))}
			<SettingRow
				description="Devices that are signed in to your account."
				label="Sessions"
			>
				<Link
					className={buttonVariants({ size: "sm", variant: "outline" })}
					href="/settings/sessions"
				>
					Manage
				</Link>
			</SettingRow>
		</SettingsCard>
	);
}
