"use client";

import type { TradeUrl } from "@hype/contracts/market";
import { Button, buttonVariants } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { RefreshCwIcon } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { OpenGiftsSetting } from "@/components/commerce/exchange/open-gifts-setting";
import { ConfirmButton } from "@/components/core/confirm-button";
import { CopyButton } from "@/components/core/copy-button";
import {
	PlayerSettingRow,
	SaveNote,
} from "@/components/core/player-setting-rows";
import { SettingChoice } from "@/components/core/setting-choice";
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
import { useT } from "@/i18n/provider";
import { api } from "@/lib/api-client";
import { needsFullSignIn } from "@/lib/full-sign-in";
import { patchOf, sentenceLabel, settingsIn } from "@/lib/player-settings";
import { SETTING_NOTES } from "@/lib/settings-index";
import { toast } from "@/lib/toast";

import { BlockedPlayersList } from "./blocked-players";
import { FeedCard } from "./feed-settings";

// Shows nothing until its own data is here, so its code comes after the page
// too (#966).
const BadgesCard = dynamic(
	() => import("./badge-settings").then((module) => module.BadgesCard),
	// A boundary of its own: the page stays while this loads (#2081).
	{ loading: () => null }
);

const PRIVACY_SETTINGS = settingsIn("privacy");
const PRIVACY_KEYS = PRIVACY_SETTINGS.map(({ key }) => key);
const TRADING_KEYS = settingsIn("trading").map(({ key }) => key);

/** Who the Titan trade URL works for, by the player's choice (#1738). */
const TITAN_LINK_NOTES: Record<string, string> = {
	friends: "Only your friends can use this link.",
	private: "Nobody can use this link while your choice for Titan is Private.",
};

export function PrivacySettings() {
	const t = useT();
	return (
		<>
			<TradingSettings />
			<SettingsCard
				description={t(
					"They can't follow you, reply to you, mention you or send you private messages, gifts or trade offers, and you don't see their posts, comments or chat messages."
				)}
				id="blocked-players"
				title={t("Blocked players")}
			>
				<BlockedPlayersList />
			</SettingsCard>
		</>
	);
}

function TradingSettings() {
	const t = useT();
	const { data, error, isPending, refetch } = useSettings();
	if (isPending) {
		// As tall as a screen, like the cards it stands for: the card under it
		// would jump down when they come (#1424).
		return <SettingsSkeleton rows={9} />;
	}
	if (!data) {
		return (
			<QueryError
				error={error}
				onRetry={refetch}
				title={t("Couldn't load your settings")}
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
	const t = useT();
	const queryClient = useQueryClient();
	const regenerate = useMutation({
		mutationFn: () =>
			api.post<{ tradeSecret: string }>("/api/core/settings/trade-secret"),
		onError: (error) => toast.error(errorMessage(error)),
		// Also after an error: the answer can be lost and the old link gone.
		onSettled: () => {
			queryClient.invalidateQueries({ queryKey: SETTINGS_QUERY_KEY });
			queryClient.invalidateQueries({ queryKey: TRADE_URL_KEY });
		},
		onSuccess: ({ tradeSecret }) => {
			toast.success(t("New trade URL generated. The old one no longer works."));
			// The old link must not stay on screen to be copied.
			queryClient.setQueryData<TradeUrl>(
				TRADE_URL_KEY,
				(old) => old && { ...old, secret: tradeSecret }
			);
		},
	});
	const origin = typeof window === "undefined" ? "" : window.location.origin;
	const link = useTradeUrl();
	const url = link.data ? titanTradeUrl(origin, link.data) : "";
	// Both links are secrets: in game they need the normal sign-in (#1561),
	// with one button for the two.
	const inGame = useInGame();
	const choice = usePlayerSettings().data?.values.tradeOffersTitan ?? "";
	const fullSignIn = inGame || needsFullSignIn(link.error);
	return (
		<SettingsCard
			action={<SaveNote keys={TRADING_KEYS} />}
			description={t(
				"Used for trade offers on the site and the gems exchange."
			)}
			id="trading"
			title={t("Trading")}
		>
			{fullSignIn ? null : (
				<SteamTradeUrlForm
					asks={false}
					id="steam-trade-url"
					saved={data.privacy.tradeUrl}
				/>
			)}
			<SettingChoice name="tradeOffersSteam" />
			<SettingRow
				description={`${t(TITAN_LINK_NOTES[choice] ?? "Anyone with this link can send you Titan trade offers.")} ${t("Regenerating invalidates the previous link.")}`}
				id="setting-titan-trade-url"
				label={
					fullSignIn ? t("Titan and Steam trade URL") : t("Titan trade URL")
				}
			>
				{url ? (
					<>
						<span className="max-w-56 truncate font-mono text-muted-foreground text-xs">
							{url}
						</span>
						<CopyButton label={t("Copy trade URL")} value={url} />
					</>
				) : null}
				{link.isPending && !fullSignIn ? (
					<Skeleton className="h-5 w-40" />
				) : null}
				{link.error && !(url || fullSignIn) ? (
					<Button onClick={() => link.refetch()} size="sm" variant="ghost">
						{t("Couldn't load it. Retry")}
					</Button>
				) : null}
				{fullSignIn ? (
					<SteamSignInButton limited />
				) : (
					<ConfirmButton
						busy={regenerate.isPending}
						confirmLabel={t("Regenerate")}
						description={t(
							"Your current Titan trade URL will stop working immediately. This cannot be undone."
						)}
						destructive
						onConfirm={() => regenerate.mutate()}
						title={t("Regenerate trade URL?")}
					>
						<RefreshCwIcon />
						{t("Regenerate")}
					</ConfirmButton>
				)}
			</SettingRow>
			<SettingChoice name="tradeOffersTitan" />
			<OpenGiftsSetting />
		</SettingsCard>
	);
}

function WebsiteCard() {
	const t = useT();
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
				title={t("Couldn't load your privacy settings")}
			/>
		);
	}
	return (
		<SettingsCard
			action={<SaveNote keys={PRIVACY_KEYS} />}
			id="website"
			title={t("Website")}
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
				description={t("Devices that are signed in to your account.")}
				label={t("Sessions")}
			>
				<Link
					className={buttonVariants({ size: "sm", variant: "outline" })}
					href="/settings/sessions"
				>
					{t("Manage")}
				</Link>
			</SettingRow>
		</SettingsCard>
	);
}
