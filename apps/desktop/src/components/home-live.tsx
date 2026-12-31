import { legendHealthPercent } from "@hype/contracts/legend-health";
import { fullNumber } from "@hype/contracts/number-format";
import { Badge } from "@hype/ui/components/badge";
import { cn } from "cn";
import { SwordsIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useState } from "react";

import { useFavorites } from "../lib/favorites";
import { useIdleBlock } from "../lib/game-run";
import { bestServer } from "../lib/home";
import type { LiveLegend, LiveNext, LiveRaid } from "../lib/live-events";
import {
	atTitle,
	LIVE_PATHS,
	legendJoinServer,
	liveCount,
	metaLine,
	nextLine,
	raidMeta,
	raidServers,
} from "../lib/live-events";
import { modeArt, serverArt } from "../lib/map-art";
import { CARD_COVER, TILE_COVER } from "../lib/map-cover";
import {
	useAccount,
	useCommand,
	useLiveEvents,
	useServers,
} from "../lib/queries";
import { connectTarget, serverName } from "../lib/servers";
import { openSitePage } from "../lib/site-pages";
import { useTimeZone } from "../lib/time";
import type { FavoriteServer, Server } from "../lib/types";
import { useNow } from "../lib/use-now";
import {
	BODY,
	CHIP,
	PRIMARY,
	SECONDARY,
	SHELL,
	TITLE,
} from "./live-card-styles";
import { GoalCard } from "./live-goal";
import { Picture } from "./picture";
import "./home-live.css";

// The site's "Live now" row (apps/web/src/components/servers/play/
// live-now.tsx), markup and classes copied: the launcher cannot import
// apps/web. Widths are the row's own (`@container`) instead of the window's:
// one column under 40rem, two from 40rem (the legend over both when there
// are three), the legend wider beside the others from 64rem.

const COLUMNS: Record<number, string> = {
	1: "grid-cols-1",
	2: "grid-cols-1 @min-[40rem]:grid-cols-2",
	3: "grid-cols-1 @min-[40rem]:grid-cols-2 @min-[64rem]:grid-cols-[1.4fr_1fr_1fr]",
};
/** With three cards the legend spans the two columns, then takes its own. */
const LEGEND_SPAN = "@min-[40rem]:col-span-2 @min-[64rem]:col-span-1";

// The site's class pictures (apps/web/public/art/classes), bundled, for a
// legend without art of its own (web `legendPicture`).
const CLASS_ART = import.meta.glob<string>(
	"../../../web/public/art/classes/*-red.webp",
	{ eager: true, import: "default", query: "?url" }
);
function classArt(className: string | null): string | null {
	const path = `../../../web/public/art/classes/${className}-red.webp`;
	return className ? (CLASS_ART[path] ?? null) : null;
}

/**
 * What is live on titan.tf (#892, #944), at the top of Home, the same row as
 * the site's Play page: Legend of the day, Daily raid and Community goal,
 * each only while it runs. A card hides when nothing of its kind runs; with
 * none there is no row and no gap, and nothing shows while it loads.
 */
export function HomeLive() {
	const events = useLiveEvents().data;
	const servers = useServers().data ?? [];
	const { favorites } = useFavorites();
	const plus = useAccount().data?.plus ?? false;
	const connect = useCommand("connect_server");
	const blocked = useIdleBlock();
	const now = useNow();
	const zone = useTimeZone();
	const count = liveCount(events);
	if (!events || count === 0) {
		return null;
	}
	const join = (server: Server) =>
		connect.mutate({ address: connectTarget(server) });
	return (
		<section
			aria-label="Live now"
			className="@container"
			data-testid="home-live"
		>
			<div className={cn("grid gap-3", COLUMNS[count])}>
				{events.legend ? (
					<LegendCard
						blocked={blocked}
						className={count === 3 ? LEGEND_SPAN : undefined}
						connecting={connect.isPending}
						join={legendJoinServer(servers, favorites, plus)}
						legend={events.legend}
						next={events.next}
						now={now}
						onJoin={join}
						zone={zone}
					/>
				) : null}
				{events.raid ? (
					<RaidCard
						beside={count > 1}
						blocked={blocked}
						connecting={connect.isPending}
						favorites={favorites}
						now={now}
						onJoin={join}
						plus={plus}
						raid={events.raid}
						servers={raidServers(servers)}
						zone={zone}
					/>
				) : null}
				{events.goal ? (
					<GoalCard goal={events.goal} now={now} zone={zone} />
				) : null}
			</div>
		</section>
	);
}

function LiveChip({ children }: { children: ReactNode }) {
	// The site's solid red; red-600 in the dark themes, where the lighter
	// dark destructive is too pale behind white text.
	return (
		<span className={cn(CHIP, "bg-destructive text-white dark:bg-red-600")}>
			<span aria-hidden="true" className="relative flex size-1.5">
				<span className="absolute inline-flex size-full animate-ping rounded-full bg-white opacity-75 motion-reduce:hidden" />
				<span className="relative inline-flex size-1.5 rounded-full bg-white" />
			</span>
			{children}
		</span>
	);
}

/** The site's LegendHealthBar (apps/web/src/components/legends). */
function LegendHealthBar({
	className,
	health,
	maxHealth,
	name,
}: {
	className?: string;
	health: number;
	maxHealth: number;
	name: string;
}) {
	const left = Math.max(0, health);
	const percent = legendHealthPercent(left, maxHealth);
	return (
		<div className={className}>
			<div
				aria-label={`${name}: health left`}
				aria-valuemax={maxHealth}
				aria-valuemin={0}
				aria-valuenow={Math.min(left, maxHealth)}
				aria-valuetext={`${percent}% health left`}
				className="h-3 overflow-hidden rounded-full bg-foreground/10"
				role="progressbar"
			>
				<span
					className="block h-full rounded-full bg-destructive transition-[width] duration-500 motion-reduce:transition-none"
					style={{ width: `${percent}%` }}
				/>
			</div>
			<p className="mt-1 flex justify-between gap-2 text-muted-foreground text-xs tabular-nums">
				<span className="truncate">
					{fullNumber(left)} of {fullNumber(maxHealth)}
				</span>
				<b className="text-foreground">{percent}%</b>
			</p>
		</div>
	);
}

/**
 * 1. Legend of the day: the awake legend, its shared health, the next
 * rotation, Join (the best legend server) and Fight.
 */
function LegendCard({
	blocked,
	className,
	connecting,
	join,
	legend,
	next,
	now,
	onJoin,
	zone,
}: {
	/** Why nothing can be joined now. */
	blocked: string | undefined;
	className?: string;
	connecting: boolean;
	join: Server | null;
	legend: LiveLegend;
	next: LiveNext | null;
	now: number;
	onJoin: (server: Server) => void;
	zone: string;
}) {
	const [broken, setBroken] = useState<string | null>(null);
	const own = legend.art && legend.art !== broken ? legend.art : null;
	const art = own ?? classArt(legend.className);
	const meta = metaLine([nextLine(next, now)]);
	const onError = () => setBroken(legend.art);
	return (
		<article
			aria-label={`Legend of the day: ${legend.name}`}
			className={cn(
				SHELL,
				art && "@min-[40rem]:pl-[calc(40%+1rem)]",
				className
			)}
		>
			{art ? (
				<div
					aria-hidden="true"
					className="absolute inset-y-0 left-0 @min-[40rem]:block hidden w-2/5"
				>
					<Picture
						alt=""
						className="size-full object-cover object-top"
						decoding="async"
						onError={onError}
						referrerPolicy="no-referrer"
						size={[320, 296]}
						src={art}
					/>
					<span className="absolute inset-0 bg-linear-to-r from-transparent to-card" />
				</div>
			) : null}
			<div className="flex gap-3">
				{art ? (
					<Picture
						alt=""
						aria-hidden="true"
						className="@min-[40rem]:hidden size-[72px] shrink-0 rounded-2xl bg-foreground/[0.06] object-cover object-top"
						decoding="async"
						onError={onError}
						referrerPolicy="no-referrer"
						size={[72, 72]}
						src={art}
					/>
				) : null}
				<div className="min-w-0 flex-1">
					<p className="flex flex-wrap items-center gap-1.5">
						<LiveChip>Awake</LiveChip>
						{legend.phaseLabel ? (
							<b className="font-bold text-xs">{legend.phaseLabel}</b>
						) : null}
					</p>
					<h2 className={cn(TITLE, "mt-2")}>{legend.name}</h2>
					{legend.numeral ? (
						<p className={cn(BODY, "mt-1")}>Legend {legend.numeral}</p>
					) : null}
				</div>
			</div>
			<LegendHealthBar
				className="mt-3"
				health={legend.health}
				maxHealth={legend.maxHealth}
				name={legend.name}
			/>
			{meta ? (
				<p
					className={cn(BODY, "mt-2 tabular-nums")}
					title={atTitle("Wakes", next?.wakesAt ?? null, zone, now)}
				>
					{meta}
				</p>
			) : null}
			<div className="mt-auto flex gap-2 pt-3">
				{join ? (
					<button
						aria-label={`Join a legend server: ${serverName(join)}`}
						className={PRIMARY}
						disabled={connecting || Boolean(blocked)}
						onClick={() => onJoin(join)}
						title={blocked ?? ""}
						type="button"
					>
						Join
					</button>
				) : null}
				<button
					className={SECONDARY}
					onClick={() => openSitePage(LIVE_PATHS.legend)}
					type="button"
				>
					Fight
				</button>
			</div>
		</article>
	);
}

/**
 * The site's WidgetThumb: a picture tile, else an icon on a soft tile. An
 * `under` picture lies below `src` and shows when that one does not load.
 */
function Thumb({
	className,
	src,
	under = null,
}: {
	className?: string;
	src: string | null;
	under?: string | null;
}) {
	const layers = [src, under].flatMap((url) => (url ? [`url("${url}")`] : []));
	return (
		<span
			aria-hidden="true"
			className={cn(
				"relative grid size-14 shrink-0 place-items-center overflow-hidden rounded-2xl bg-center bg-cover bg-foreground/[0.06] text-muted-foreground",
				className
			)}
			style={{ backgroundImage: layers.join(", ") || undefined }}
		>
			{layers.length > 0 ? null : <SwordsIcon className="size-5" />}
		</span>
	);
}

/**
 * 2. Daily raid: today's gamemode, its servers, when it ends, Join. In a row
 * with a taller card its picture lies on top and grows into the room that is
 * left, so the card is never half empty.
 */
function RaidCard({
	beside,
	blocked,
	connecting,
	favorites,
	now,
	onJoin,
	plus,
	raid,
	servers,
	zone,
}: {
	/** Another card stands in the same row. */
	beside: boolean;
	/** Why nothing can be joined now. */
	blocked: string | undefined;
	connecting: boolean;
	favorites: readonly FavoriteServer[];
	now: number;
	onJoin: (server: Server) => void;
	/** A Titan+ member gets into a server with only kept seats left. */
	plus: boolean;
	raid: LiveRaid;
	servers: Server[];
	zone: string;
}) {
	const best = bestServer(servers, favorites, plus);
	const shown = best ?? servers[0] ?? null;
	const thumb = shown ? serverArt(shown, TILE_COVER) : null;
	const under = shown ? modeArt(shown) : null;
	const tall = beside && Boolean(thumb ?? under);
	const bonus = raid.multiplier ? ` ${raid.multiplier}X` : "";
	return (
		<article aria-label={`Daily raid: ${raid.gamemode}`} className={SHELL}>
			{tall ? (
				<Thumb
					className="@min-[40rem]:mb-3 @min-[40rem]:grid hidden h-auto min-h-24 w-full flex-1"
					src={shown ? serverArt(shown, CARD_COVER) : null}
					under={under}
				/>
			) : null}
			<div className="flex gap-3">
				<Thumb
					className={tall ? "@min-[40rem]:hidden" : undefined}
					src={thumb}
					under={under}
				/>
				<div className="min-w-0 flex-1">
					<Badge className="bg-brand/20 text-foreground" variant="secondary">
						Daily raid{bonus}
					</Badge>
					<h2 className={cn(TITLE, "mt-2")}>{raid.gamemode}</h2>
					<p
						className={cn(BODY, "mt-1")}
						title={atTitle("Ends", raid.endsAt, zone, now)}
					>
						{raidMeta(raid, servers.length, now)}
					</p>
				</div>
			</div>
			<div className="mt-auto flex gap-2 pt-3">
				{best ? (
					<button
						aria-label={`Join the daily raid: ${serverName(best)}`}
						className={SECONDARY}
						disabled={connecting || Boolean(blocked)}
						onClick={() => onJoin(best)}
						title={blocked ?? ""}
						type="button"
					>
						Join
					</button>
				) : (
					<button
						className={SECONDARY}
						onClick={() => openSitePage(LIVE_PATHS.raid)}
						type="button"
					>
						See servers
					</button>
				)}
			</div>
		</article>
	);
}
