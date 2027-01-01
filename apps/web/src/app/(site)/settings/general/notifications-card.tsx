"use client";

import type { PushCategory } from "@hype/contracts/push";
import { Switch } from "@hype/ui/components/switch";
import type { ReactNode } from "react";

import {
	CATEGORY_ORDER,
	categoryOf,
} from "@/components/core/notification-categories";
import { SettingRow, SettingsCard } from "@/components/core/setting-controls";
import { NewBadge } from "@/components/site/new-badge";
import { QueryError } from "@/components/site/query-state";
import { useT } from "@/i18n/provider";
import {
	type NotificationFlag,
	useNotificationPrefs,
	useSaveNotificationPrefs,
} from "@/lib/notification-prefs";

import { BrowserPushRow } from "./browser-push-row";

/** What each category holds; the names are the notifications page's. */
const CATEGORY_TEXT: Record<PushCategory, string> = {
	activity: "Comments, likes and mentions.",
	casino: "Results of coinflips, the jackpot and the lottery.",
	forum: "Replies to your threads and posts.",
	items: "Items, rewards and your tournament results.",
	market: "Sold items, filled buy orders and ended listings.",
	store: "Purchases, deliveries and Titan+.",
	support: "Replies to your support tickets.",
	system: "Account, invoice and security notices.",
	team: "Messages, friend requests, and party, guild and faction invites.",
	trading: "Trade offers sent to you and their results.",
};

/** `id` lets the settings search jump to the switches under it. */
function Heading({ children, id }: { children: ReactNode; id?: string }) {
	return (
		<h2
			className="scroll-mt-20 pt-4 pb-2 font-medium text-muted-foreground text-xs"
			id={id}
		>
			{children}
			<NewBadge anchor={id} className="ml-2 align-middle" />
		</h2>
	);
}

/**
 * Settings → General → Notifications (#1532): where notifications show up
 * (this browser, the launcher, the phone app) and which kinds. The bell keeps
 * every notification whatever is chosen here, except event reminders, Storm
 * reminders (#1973), votes, wishlist news (#4987) and guild giveaways (#6337):
 * off means none at all.
 * The phone app has the same category switches.
 */
export function NotificationsCard() {
	const t = useT();
	const { data, error, refetch } = useNotificationPrefs();
	const save = useSaveNotificationPrefs(
		t("Notification setting was not changed")
	);
	if (!data) {
		return error ? (
			<SettingsCard id="notifications" title={t("Notifications")}>
				<QueryError
					error={error}
					onRetry={() => refetch()}
					title={t("Couldn't load your settings")}
				/>
			</SettingsCard>
		) : null;
	}
	const flag = (key: NotificationFlag, label: string) => (
		<Switch
			aria-label={label}
			checked={data[key]}
			onCheckedChange={(next) => save.mutate({ [key]: next })}
		/>
	);
	return (
		<SettingsCard
			description={t(
				"Where Titan notifies you, and about what. The bell on the site keeps everything except the reminders, votes, wishlist news and guild giveaways you turn off."
			)}
			id="notifications"
			title={t("Notifications")}
		>
			<Heading>{t("Where")}</Heading>
			<BrowserPushRow />
			<SettingRow
				description={t(
					"Windows notifications, also while the launcher is minimized."
				)}
				id="setting-launcher-notifications"
				inline
				label={t("Launcher")}
			>
				{flag("launcher", t("Launcher"))}
			</SettingRow>
			{data.launcher ? (
				<SettingRow
					description={t(
						"The launcher shows nothing until you close the game."
					)}
					id="setting-launcher-quiet"
					inline
					label={t("Quiet while a game runs")}
				>
					{flag("launcherQuietInGame", t("Quiet while a game runs"))}
				</SettingRow>
			) : null}
			<SettingRow
				description={t("On every phone you signed in to the app with.")}
				id="setting-phone-notifications"
				inline
				label={t("Phone app")}
			>
				{flag("push", t("Phone app"))}
			</SettingRow>
			<Heading id="notification-topics">{t("About what")}</Heading>
			{CATEGORY_ORDER.map((key) => {
				const label = t(categoryOf(key).label);
				return (
					<SettingRow
						description={t(CATEGORY_TEXT[key])}
						inline
						key={key}
						label={label}
					>
						<Switch
							aria-label={label}
							checked={data.categories[key]}
							onCheckedChange={(next) =>
								save.mutate({ categories: { [key]: next } })
							}
						/>
					</SettingRow>
				);
			})}
			<SettingRow
				description={t(
					"A notification 30 minutes before an event you answered Going or Maybe."
				)}
				id="setting-event-reminders"
				inline
				label={t("Event reminders")}
			>
				{flag("eventReminders", t("Event reminders"))}
			</SettingRow>
			<SettingRow
				description={t(
					"A notification 10 minutes before each Overcharge Storm."
				)}
				id="setting-storm-reminders"
				inline
				label={t("Storm reminders")}
			>
				{flag("stormReminders", t("Storm reminders"))}
			</SettingRow>
			<SettingRow
				description={t(
					"In the bell when a community vote opens, or when someone you follow posts a poll in the forum."
				)}
				id="setting-new-votes"
				inline
				label={t("New votes")}
			>
				{flag("newVotes", t("New votes"))}
			</SettingRow>
			<SettingRow
				description={t("In the bell when a vote or poll you voted in closes.")}
				id="setting-vote-results"
				inline
				label={t("Vote results")}
			>
				{flag("voteResults", t("Vote results"))}
			</SettingRow>
			<SettingRow
				description={t(
					"A notification when an item on your wishlist goes on sale."
				)}
				id="setting-wishlist-sale"
				inline
				label={t("Wishlist sales")}
			>
				{flag("wishlistSale", t("Wishlist sales"))}
			</SettingRow>
			<SettingRow
				description={t(
					"A notification when the shop sells an item on your wishlist again."
				)}
				id="setting-wishlist-back"
				inline
				label={t("Back in the shop")}
			>
				{flag("wishlistBack", t("Back in the shop"))}
			</SettingRow>
			<SettingRow
				description={t(
					"A notification when a member of your guild starts a giveaway for members only."
				)}
				id="setting-guild-giveaways"
				inline
				label={t("Guild giveaways")}
			>
				{flag("guildGiveaways", t("Guild giveaways"))}
			</SettingRow>
			<SettingRow
				description={t(
					"Show what somebody wrote to you in notifications of the browser and the launcher. Off, they only say who wrote."
				)}
				id="setting-message-text"
				inline
				label={t("Show message text")}
			>
				{flag("showPrivateText", t("Show message text"))}
			</SettingRow>
			{data.quietHours.enabled ? (
				<p className="py-3 text-muted-foreground text-xs">
					{t("The quiet hours you set in the phone app count for every place.")}
				</p>
			) : null}
		</SettingsCard>
	);
}
