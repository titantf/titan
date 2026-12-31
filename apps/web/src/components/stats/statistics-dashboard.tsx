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
import { CurrencyAmount } from "@/components/core/currency-amount";
import type { Currency } from "@/components/core/currency-icon";
import type { StatGlyphName } from "@/components/stats/stat-glyphs";
import { STATS_PAGES, type StatsTab } from "@/config/stats-pages";
import { useMe } from "@/hooks/use-me";
import { usePageTab } from "@/hooks/use-page-tab";
import { useShownZone } from "@/hooks/use-viewer-zone";
import { roleOf } from "@/lib/staff-role";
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
	icon,
}: {
	prefix: string;
	counts: WindowCounts | null;
	icon: StatGlyphName;
}) {
	if (!counts) {
		return null;
	}
	return (
		<>
			{WINDOW_ORDER.map((w) => (
				<StatTile
					icon={icon}
					key={w}
					label={`${prefix} ${WINDOW_LABELS[w]}`}
					value={statNum(counts[w])}
				/>
			))}
		</>
	);
}

const tile = (
	icon: StatGlyphName,
	label: string,
	value: Metric,
	format = fmt
) => <StatTile icon={icon} key={label} label={label} value={format(value)} />;

/** An amount of a currency: its own icon stands in for the tile's glyph. */
const amountTile = (currency: Currency, label: string, value: Metric) => (
	<StatTile
		key={label}
		label={label}
		value={
			value === null ? (
				fmt(value)
			) : (
				<CurrencyAmount amount={value} currency={currency} />
			)
		}
	/>
);

function Overview({ o }: { o: StatisticsData["overview"] }) {
	const g = (key: string): Metric => o.general[key] ?? null;
	return (
		<div className="space-y-6">
			<Section title="General" tone="yellow">
				<StatGrid>
					{tile("multiplayer", "Unique players", g("players"))}
					{tile("globe", "Unique countries", g("countries"))}
					{amountTile("xp", "XP", g("xp"))}
					{tile("chevrons", "Community level", g("communityLevel"))}
					{amountTile("credits", "Currency", g("credits"))}
					{amountTile("gems", "Gems", g("gems"))}
					{tile("items", "Items available", g("itemsAvailable"))}
					{tile("items", "Items in circulation", g("itemsInCirculation"))}
					{tile("clock", "Hours played", g("hoursPlayed"))}
					{tile("clock", "Hours played (RED)", g("hoursRed"))}
					{tile("clock", "Hours played (BLU)", g("hoursBlu"))}
					{tile("clock", "Hours played (SPEC)", g("hoursSpec"))}
					{tile("skull", "Kills", g("kills"))}
					{tile("multiplayer", "Assists", g("assists"))}
					{tile("tombstone", "Deaths", g("deaths"))}
					{tile("robot", "Robot kills", g("robotKills"))}
					{tile("engineer", "Robot assists", g("robotAssists"))}
					{tile("tank", "Robot deaths", g("robotDeaths"))}
					{tile("trophy", "Rounds won", g("roundsWon"))}
					{tile("clipboard", "Contracts completed", g("contractsCompleted"))}
				</StatGrid>
			</Section>
			<Section title="Players" tone="titan">
				<StatGrid className="xl:grid-cols-4">
					<WindowTiles counts={o.players.played} icon="clock" prefix="Played" />
					<WindowTiles
						counts={o.players.new}
						icon="multiplayer"
						prefix="New players"
					/>
					<WindowTiles
						counts={o.players.returning}
						icon="multiplayer"
						prefix="Returning players"
					/>
				</StatGrid>
			</Section>
			<Section title="Website" tone="titan">
				<StatGrid>
					<WindowTiles
						counts={o.website.loggedIn}
						icon="globe"
						prefix="Logged in"
					/>
					{tile("smile", "Emotes", o.website.emotes)}
				</StatGrid>
			</Section>
			<div className="grid gap-6 lg:grid-cols-2">
				<Section title="Posts" tone="titan">
					<StatGrid className="sm:grid-cols-4 lg:grid-cols-4 xl:grid-cols-4">
						{tile("commentary", "Posts", o.activity.posts)}
						{tile("chat", "Comments", o.activity.comments)}
						{tile("heart", "Likes", o.activity.likes)}
						{tile("bell", "Subscribed", o.activity.subscribed)}
					</StatGrid>
				</Section>
				<Section title="Forums" tone="titan">
					<StatGrid className="sm:grid-cols-4 lg:grid-cols-4 xl:grid-cols-4">
						{tile("forums", "Threads", o.forums.threads)}
						{tile("chat", "Comments", o.forums.comments)}
						{tile("smile", "Reactions", o.forums.reactions)}
						{tile("bell", "Subscribed", o.forums.subscribed)}
					</StatGrid>
				</Section>
			</div>
			<Section title="Others" tone="orange">
				<StatGrid className="xl:grid-cols-4">
					{tile("items", "Installed content pack", o.others.contentPack)}
					{tile("bell", "Notifications", o.others.notifications)}
					{tile("gem", "Gems exchange orders", o.others.gemsExchangeOrders)}
					{tile("coin", "Refined cashed out", o.others.refinedCashedOut, fmt2)}
					<StatTile
						hint={
							o.donations?.otherCurrencies.length
								? `+ ${o.donations.otherCurrencies.map((d) => `${d.currency} ${fmt2(d.amount)}`).join(", ")}`
								: undefined
						}
						icon="moneybag"
						label={`Titan+ payments received (${o.donations?.currency ?? "SGD"})`}
						value={fmt2(o.others.donationsReceived)}
					/>
					{tile("ticket", "Coupons claimed", o.others.couponsClaimed)}
					{tile("pennant", "Reports", o.others.reports)}
					{tile("clipboard", "Applications", o.others.applications)}
				</StatGrid>
			</Section>
			<Section title="Events" tone="blue">
				<StatGrid className="xl:grid-cols-5">
					{tile("sun", "Summer Wars 2017 points", o.events.summerWar2017Points)}
					{tile(
						"sun",
						"Summer Challenge 2017 damage",
						o.events.summerChallenge2017Damage
					)}
					{tile(
						"safe",
						"Break the Safe attempts",
						o.events.breakTheSafeAttempts
					)}
					{tile(
						"skull",
						"Community Killing Camp level",
						o.events.killingCampLevel
					)}
					{tile(
						"tank",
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
	const zone = useShownZone();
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
				<div className="rounded-lg bg-tint p-3">
					<div className="mb-2 font-medium text-xs">Daily peak, all time</div>
					<AreaChart data={p.daily} series={both} title="Daily peak" />
				</div>
				<div className="rounded-lg bg-tint p-3">
					<div className="mb-2 font-medium text-xs">Last 24 hours</div>
					<AreaChart
						data={p.last24h}
						formatLabel={(l) => (l ? formatDateTime(l, zone) : "")}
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

const TABS = Object.keys(STATS_PAGES) as StatsTab[];

/**
 * Tabbed statistics dashboard (legacy load_statistics.php). The open tab is
 * the page in the address bar, so Back and a refresh keep it.
 */
export function StatisticsDashboard({ data }: { data: StatisticsData }) {
	const { data: me } = useMe();
	const isMod = me ? hasRole(roleOf(me), "mod") : false;
	const [page, select] = usePageTab(STATS_PAGES, "overview");
	// Research is for staff: anyone else who opens its address gets the overview.
	const tab = page === "research" && !isMod ? "overview" : page;
	return (
		<Tabs onValueChange={(next) => select(next as StatsTab)} value={tab}>
			<TabsScroller className="mb-2">
				<TabsList variant="line">
					{TABS.filter((name) => isMod || name !== "research").map((name) => (
						<TabsTrigger key={name} value={name}>
							{STATS_PAGES[name].label}
						</TabsTrigger>
					))}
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
