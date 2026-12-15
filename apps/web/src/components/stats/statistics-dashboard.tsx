"use client";

import { hasRole } from "@hype/auth/role-rank";
import type {
	Metric,
	StatisticsData,
	WindowCounts,
} from "@hype/contracts/stats";
import {
	Tabs,
	TabsContent,
	TabsList,
	TabsScroller,
	TabsTrigger,
} from "@hype/ui/components/tabs";
import { useMe } from "@/hooks/use-me";
import { AreaChart } from "./charts";
import { fmt, fmt2, formatDateTime } from "./format";
import { MassDisconnects } from "./mass-disconnects";
import { hasPlayerCounts } from "./series-data";
import { EmptyPanel, RangePanels } from "./series-panels";
import { ServerSessions } from "./server-sessions";
import { statNum } from "./stat-num";
import { Section, StatGrid, StatTile } from "./stat-tile";

const WINDOW_LABELS: Record<keyof WindowCounts, string> = {
	"1M": "last month",
	"1w": "last week",
	"1y": "last year",
	"24h": "last 24 hours",
};
const WINDOW_ORDER: (keyof WindowCounts)[] = ["24h", "1w", "1M", "1y"];

/** One tile per window; none when the source has no data yet (`null`). */
function WindowTiles({
	prefix,
	counts,
}: {
	prefix: string;
	counts: WindowCounts | null;
}) {
	if (!counts) {
		return null;
	}
	return (
		<>
			{WINDOW_ORDER.map((w) => (
				<StatTile
					key={w}
					label={`${prefix} ${WINDOW_LABELS[w]}`}
					value={statNum(counts[w])}
				/>
			))}
		</>
	);
}

const tile = (label: string, value: Metric, format = fmt) => (
	<StatTile key={label} label={label} value={format(value)} />
);

function Overview({ o }: { o: StatisticsData["overview"] }) {
	const g = (key: string): Metric => o.general[key] ?? null;
	return (
		<div className="space-y-6">
			<Section title="General">
				<StatGrid>
					{tile("Unique players", g("players"))}
					{tile("Unique countries", g("countries"))}
					{tile("XP", g("xp"))}
					{tile("Community level", g("communityLevel"))}
					{tile(
						"Currency ($)",
						g("credits") === null ? null : (g("credits") ?? 0) / 100,
						fmt2
					)}
					{tile("Gems", g("gems"))}
					{tile("Items available", g("itemsAvailable"))}
					{tile("Items in circulation", g("itemsInCirculation"))}
					{tile("Hours played", g("hoursPlayed"))}
					{tile("Hours played (RED)", g("hoursRed"))}
					{tile("Hours played (BLU)", g("hoursBlu"))}
					{tile("Hours played (SPEC)", g("hoursSpec"))}
					{tile("Kills", g("kills"))}
					{tile("Assists", g("assists"))}
					{tile("Deaths", g("deaths"))}
					{tile("Robot kills", g("robotKills"))}
					{tile("Robot assists", g("robotAssists"))}
					{tile("Robot deaths", g("robotDeaths"))}
					{tile("Rounds won", g("roundsWon"))}
					{tile("Quests completed", g("questsCompleted"))}
				</StatGrid>
			</Section>
			<Section title="Players">
				<StatGrid className="xl:grid-cols-4">
					<WindowTiles counts={o.players.played} prefix="Played" />
					<WindowTiles counts={o.players.new} prefix="New players" />
					<WindowTiles
						counts={o.players.returning}
						prefix="Returning players"
					/>
				</StatGrid>
			</Section>
			<Section title="Website">
				<StatGrid>
					<WindowTiles counts={o.website.loggedIn} prefix="Logged in" />
					{tile("Emotes", o.website.emotes)}
					{tile("Help articles", o.website.helpArticles)}
				</StatGrid>
			</Section>
			<div className="grid gap-6 lg:grid-cols-2">
				<Section title="Posts">
					<StatGrid className="sm:grid-cols-4 lg:grid-cols-4 xl:grid-cols-4">
						{tile("Posts", o.activity.posts)}
						{tile("Comments", o.activity.comments)}
						{tile("Likes", o.activity.likes)}
						{tile("Subscribed", o.activity.subscribed)}
					</StatGrid>
				</Section>
				<Section title="Forums">
					<StatGrid className="sm:grid-cols-4 lg:grid-cols-4 xl:grid-cols-4">
						{tile("Threads", o.forums.threads)}
						{tile("Comments", o.forums.comments)}
						{tile("Reactions", o.forums.reactions)}
						{tile("Subscribed", o.forums.subscribed)}
					</StatGrid>
				</Section>
			</div>
			<Section title="Others">
				<StatGrid className="xl:grid-cols-4">
					{tile("Installed content pack", o.others.contentPack)}
					{tile("Notifications", o.others.notifications)}
					{tile("Gems exchange orders", o.others.gemsExchangeOrders)}
					{tile("Refined cashed out", o.others.refinedCashedOut, fmt2)}
					<StatTile
						hint={
							o.donations?.otherCurrencies.length
								? `+ ${o.donations.otherCurrencies.map((d) => `${d.currency} ${fmt2(d.amount)}`).join(", ")}`
								: undefined
						}
						label={`Titan+ payments received (${o.donations?.currency ?? "SGD"})`}
						value={fmt2(o.others.donationsReceived)}
					/>
					{tile("Coupons claimed", o.others.couponsClaimed)}
					{tile("Reports", o.others.reports)}
					{tile("Applications", o.others.applications)}
				</StatGrid>
			</Section>
			<Section title="Events">
				<StatGrid className="xl:grid-cols-5">
					{tile("Summer Wars 2017 points", o.events.summerWar2017Points)}
					{tile(
						"Summer Challenge 2017 damage",
						o.events.summerChallenge2017Damage
					)}
					{tile("Break the Safe attempts", o.events.breakTheSafeAttempts)}
					{tile("Community Killing Camp level", o.events.killingCampLevel)}
					{tile(
						"Community Tour of Destruction level",
						o.events.tourOfDestructionLevel
					)}
				</StatGrid>
			</Section>
		</div>
	);
}

/* --------------------------------- players -------------------------------- */

const NO_PLAYER_COUNTS = {
	description:
		"The network player count is saved every 5 minutes while servers report in.",
	title: "No player counts recorded yet",
};

function Players({ p }: { p: StatisticsData["players"] }) {
	if (!hasPlayerCounts(p)) {
		return <EmptyPanel {...NO_PLAYER_COUNTS} />;
	}
	const both = [
		{ key: "players", label: "Players" },
		{ key: "bots", label: "Bots", muted: true },
	];
	return (
		<div className="space-y-6">
			<div className="grid gap-4 lg:grid-cols-2">
				<div className="rounded-lg border p-3">
					<div className="mb-2 font-medium text-xs">Daily peak, all time</div>
					<AreaChart data={p.daily} series={both} title="Daily peak" />
				</div>
				<div className="rounded-lg border p-3">
					<div className="mb-2 font-medium text-xs">Last 24 hours</div>
					<AreaChart
						data={p.last24h}
						formatLabel={(l) => (l ? formatDateTime(l) : "")}
						series={both}
						title="Last 24 hours"
					/>
				</div>
			</div>
			<RangePanels empty={NO_PLAYER_COUNTS} ranges={p.windows} />
		</div>
	);
}

/* --------------------------------- shell ---------------------------------- */

/** Tabbed statistics dashboard (legacy load_statistics.php). */
export function StatisticsDashboard({ data }: { data: StatisticsData }) {
	const { data: me } = useMe();
	const isMod = me ? hasRole(me.user.role, "mod") : false;
	return (
		<Tabs defaultValue="overview">
			<TabsScroller className="mb-2">
				<TabsList variant="line">
					<TabsTrigger value="overview">Overview</TabsTrigger>
					<TabsTrigger value="games">Games</TabsTrigger>
					<TabsTrigger value="servers">Servers</TabsTrigger>
					<TabsTrigger value="players">Players</TabsTrigger>
					<TabsTrigger value="chat">Chat</TabsTrigger>
					{isMod ? <TabsTrigger value="research">Research</TabsTrigger> : null}
				</TabsList>
			</TabsScroller>
			<TabsContent value="overview">
				<Overview o={data.overview} />
			</TabsContent>
			<TabsContent value="games">
				<RangePanels
					empty={{
						description:
							"Sessions and playtime show here once players join a Titan server.",
						title: "No game sessions recorded yet",
					}}
					ranges={data.games}
				/>
			</TabsContent>
			<TabsContent value="servers">
				<ServerSessions s={data.servers} />
			</TabsContent>
			<TabsContent value="players">
				<Players p={data.players} />
			</TabsContent>
			<TabsContent value="chat">
				<RangePanels
					empty={{
						description:
							"Message counts show here once players chat on a Titan server.",
						title: "No chat messages recorded yet",
					}}
					ranges={data.chat}
				/>
			</TabsContent>
			{isMod ? (
				<TabsContent value="research">
					<MassDisconnects />
				</TabsContent>
			) : null}
		</Tabs>
	);
}
