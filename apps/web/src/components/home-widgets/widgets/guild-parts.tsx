"use client";

import type {
	GuildContractWeek,
	GuildPickedContract,
} from "@hype/contracts/guild-contracts";
import type { GuildActivity } from "@hype/contracts/guild-social";
import type { GuildDetail, GuildSummary } from "@hype/contracts/guilds";
import { useQuery } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";

import { progressPercent } from "@/components/contracts/contract-math";
import { logLine } from "@/components/guilds-hq/hq/log-line";
import { activityFrom } from "@/components/guilds-hq/live/activity-from";
import { guildVars } from "@/components/guilds-hq/parts";
import { MEDAL_NAMES } from "@/components/guilds-hq/words";
import type { BrowserResponse } from "@/components/servers/types";
import { RelativeTime } from "@/components/site/relative-time";
import { useT } from "@/i18n/provider";
import { api } from "@/lib/api-client";
import { formatNumber } from "@/lib/format";
import { myGuildPartKey, serverBrowserKey } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";

import { WidgetEmpty, WidgetLoading } from "../widget-card";
import { firstLoad, WidgetFailed } from "../widget-failed";
import { useWidgetSeed } from "../widget-seed";
import { friendsPlaying } from "./friends";

/** Log lines the card shows. */
export const ACTIVITY_ROWS = 5;
/** Without the live stream, the log and the contract are read this often. */
const GUILD_POLL_MS = 60_000;
/** The member list changes with joins and leaves (log lines refresh it too). */
const MEMBERS_STALE_MS = 5 * 60_000;

const guildPath = (tag: string) => `/api/guilds/${encodeURIComponent(tag)}`;
export const guildHref = (tag: string) =>
	`/guilds/${encodeURIComponent(tag)}` as Route;

/**
 * The newest lines of the guild log (GET /api/guilds/:tag/activity). Under
 * MY_GUILD_KEY, so a new line in any guild (live topic "guild-log") refetches
 * it; without the stream it polls.
 */
function useLatestActivity(tag: string) {
	return useQuery({
		queryFn: () =>
			api.get<GuildActivity>(`${guildPath(tag)}/activity`, {
				limit: ACTIVITY_ROWS,
			}),
		queryKey: myGuildPartKey(tag, "activity"),
		refetchInterval: livePoll(GUILD_POLL_MS),
		refetchIntervalInBackground: false,
		retry: false,
	});
}

/** This week's picked contracts (GET /api/guilds/:tag/contracts, members only). */
function useContractWeek(tag: string) {
	return useQuery({
		queryFn: () => api.get<GuildContractWeek>(`${guildPath(tag)}/contracts`),
		queryKey: myGuildPartKey(tag, "contracts"),
		refetchInterval: livePoll(GUILD_POLL_MS),
		refetchIntervalInBackground: false,
		retry: false,
	});
}

/**
 * Members on a live Titan server now: the guild's members (GET
 * /api/guilds/:tag) met with the server list (the Play page's own query, as
 * the Friends card reads it). Null while either is unknown.
 */
export function usePlayingNow(tag: string): number | null {
	const seed = useWidgetSeed();
	const detail = useQuery({
		queryFn: () => api.get<GuildDetail>(guildPath(tag)),
		queryKey: myGuildPartKey(tag, "detail"),
		retry: false,
		staleTime: MEMBERS_STALE_MS,
	});
	const browser = useQuery({
		initialData: seed.servers ?? undefined,
		queryFn: () => api.get<BrowserResponse>("/api/servers"),
		queryKey: serverBrowserKey(""),
		refetchInterval: livePoll(15_000),
		refetchIntervalInBackground: false,
		retry: false,
	});
	if (!(detail.data && browser.data)) {
		return null;
	}
	return friendsPlaying(
		detail.data.members.map((m) => m.steamId),
		browser.data
	).length;
}

/** The contract the card shows: a pinned one, else one still open, else the first. */
export function currentContract(
	week: GuildContractWeek | undefined
): GuildPickedContract | null {
	const picks = week?.contracts ?? [];
	return (
		picks.find((c) => c.pinned) ??
		picks.find((c) => !c.completed) ??
		picks[0] ??
		null
	);
}

/** The guild contract of the week and its bar (#797). */
export function ContractLine({ guild }: { guild: GuildSummary }) {
	const t = useT();
	const week = useContractWeek(guild.tag);
	if (firstLoad(week)) {
		return <WidgetLoading rows={1} />;
	}
	if (!week.data) {
		return (
			<div className="mb-3">
				<WidgetFailed queries={[week]}>
					{t("Could not load the guild contract.")}
				</WidgetFailed>
			</div>
		);
	}
	const contract = currentContract(week.data);
	if (!contract) {
		return (
			<p className="mb-3 text-muted-foreground text-xs">
				{t("No guild contract picked this week.")}
			</p>
		);
	}
	const done = progressPercent(contract.progress, contract.goal);
	return (
		<Link
			className="-mx-2 mb-2 block rounded-xl px-2 py-1.5 hover:bg-background/70"
			href={guildHref(guild.tag)}
			style={guildVars(guild.color)}
		>
			<span className="flex items-baseline justify-between gap-2 text-xs">
				<span className="truncate font-semibold">{contract.name}</span>
				<span className="shrink-0 text-muted-foreground tabular-nums">
					{contract.medal ? `${t(MEDAL_NAMES[contract.medal])} · ` : null}
					{done}%
				</span>
			</span>
			<span
				aria-label={t("{name}: {percent}% done", {
					name: contract.name,
					percent: done,
				})}
				aria-valuemax={100}
				aria-valuemin={0}
				aria-valuenow={done}
				className="my-1.5 block h-1 overflow-hidden rounded-full bg-foreground/10"
				role="progressbar"
			>
				<span
					className="block h-full rounded-full bg-brand"
					style={{ width: `${done}%` }}
				/>
			</span>
			<span className="block text-muted-foreground text-xs tabular-nums">
				{formatNumber(Math.min(contract.progress, contract.goal))} /{" "}
				{formatNumber(contract.goal)} ·{" "}
				{contract.contributors === 1
					? t("{count} member helping", { count: contract.contributors })
					: t("{count} members helping", { count: contract.contributors })}
			</span>
		</Link>
	);
}

/** The newest log lines, drawn as on the guild's own log (logLine), with time ago. */
export function Activity({ guild }: { guild: GuildSummary }) {
	const t = useT();
	const log = useLatestActivity(guild.tag);
	if (firstLoad(log)) {
		return <WidgetLoading rows={ACTIVITY_ROWS} />;
	}
	if (!log.data) {
		return (
			<WidgetFailed queries={[log]}>
				{t("Could not load the guild log.")}
			</WidgetFailed>
		);
	}
	const entries = activityFrom(log.data.items).slice(0, ACTIVITY_ROWS);
	if (entries.length === 0) {
		return (
			<WidgetEmpty>{t("Nothing has happened in the guild yet.")}</WidgetEmpty>
		);
	}
	return (
		<ol className="space-y-2.5" style={guildVars(guild.color)}>
			{entries.map((entry) => {
				const { icon, text } = logLine(entry);
				return (
					<li className="flex items-start gap-2.5 text-sm" key={entry.id}>
						{icon}
						<p className="min-w-0 flex-1 pt-0.5 leading-snug [overflow-wrap:anywhere]">
							{text}{" "}
							<RelativeTime
								className="text-muted-foreground text-xs"
								date={entry.at}
							/>
						</p>
					</li>
				);
			})}
		</ol>
	);
}
