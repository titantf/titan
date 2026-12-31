"use client";

import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { ArrowRightIcon, LockIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { Flag } from "@/components/core/flag";
import { MapPicture } from "@/components/servers/map-picture";
import { coverOf } from "@/components/servers/modes";
import { mapHref } from "@/components/servers/rotation-model";
import { serverFlag, serverPlace } from "@/components/servers/server-place";
import { RelativeTime } from "@/components/site/relative-time";
import { useMe } from "@/hooks/use-me";
import { BoostBadge } from "./boosts/boost-badge";
import type { Row } from "./browser-model";
import { FavoriteStar } from "./favorite-toggle";
import { PingMeter } from "./ping-meter";
import { PlayerIcons } from "./player-icons";
import { SeatMeter } from "./seat-meter";
import { ConnectButton, CopyAddressButton } from "./server-actions";
import { ServerInfoButton } from "./server-info";
import {
	NextMap,
	PlaylistButton,
	TimeOnMap,
	useRotations,
} from "./server-rotation";
import { noWayIn, plusSeats } from "./server-status";
import { SponsorChip } from "./sponsor-chip";
import { TapHint } from "./tap-hint";
import type { ListFavorites } from "./use-favorites";
import { serverHref, serverName } from "./utils";

/** Players shown before the rest fold into "+N": one line of the column. */
const MAX_FACES = 5;

/**
 * Column template shared by the rows and the list header. It follows the
 * list's own width, not the screen's: beside the menu a tablet has no room for
 * four columns, and the names shrank to "Mac...". The last column has a least
 * width, that of Join and two buttons: the header has nothing in it, and with
 * plain `auto` its other names stood 120 px beside their columns.
 */
export const ROW_GRID =
	"@3xl:grid-cols-[minmax(0,1fr)_11.5rem_6.5rem_minmax(7.625rem,auto)]";

function Seats({ row }: { row: Row }) {
	const { humans, connecting, bots, slots, occupancy } = row;
	const full = occupancy === "full";
	const kept = plusSeats(row);
	let note: string | null = null;
	if (full) {
		note = connecting > 0 ? `Full, ${connecting} joining` : "Full";
	} else if (kept > 0) {
		note = `Last ${kept} for Titan+`;
	} else if (connecting > 0) {
		note = `${connecting} joining`;
	} else if (bots > 0) {
		note = `${bots} ${bots === 1 ? "bot" : "bots"}`;
	}
	const { players } = row.server;
	/* In a narrow list the two parts are cells of the row itself: the faces take
	 * its whole width, on a line of their own under the count. */
	return (
		<div className="@3xl:order-3 @3xl:block contents min-w-0 @3xl:space-y-1.5">
			<div className="min-w-0 space-y-1.5">
				<div className="flex items-baseline justify-between gap-2 text-sm tabular-nums">
					<span className="whitespace-nowrap">
						<span className="font-semibold">{humans}</span>
						<span className="text-muted-foreground"> / {slots}</span>
					</span>
					{note ? (
						<span
							className={cn(
								"truncate text-xs",
								full ? "font-medium text-foreground" : "text-muted-foreground"
							)}
						>
							{note}
						</span>
					) : null}
				</div>
				<SeatMeter row={row} tone="mode" />
			</div>
			{players.length + bots > 0 ? (
				<div className="order-1 col-span-full">
					<PlayerIcons
						bots={bots}
						className="gap-2"
						max={MAX_FACES}
						players={players}
					/>
				</div>
			) : null}
		</div>
	);
}

function Badges({ row }: { row: Row }) {
	const s = row.server.state;
	const { boost, sponsor } = row.server;
	return (
		<>
			{/* #1191: wide enough for a name plus its status tag ("is AFK"). A narrow list has it on its own line (SponsorLine). */}
			{sponsor ? (
				<SponsorChip
					className="@3xl:inline-flex hidden max-w-80"
					sponsor={sponsor}
				/>
			) : null}
			{boost ? <BoostBadge boost={boost} /> : null}
			{row.server.featured ? (
				<Badge
					className="shrink-0 bg-brand/20 text-foreground"
					variant="secondary"
				>
					Featured
				</Badge>
			) : null}
			{row.kinds.includes("new") ? (
				<Badge className="shrink-0" variant="secondary">
					New
				</Badge>
			) : null}
			{row.server.dailyRaid ? (
				<TapHint tip="Today's daily raid: double gems and XP on this game mode.">
					<Badge className="bg-brand/20 text-foreground" variant="secondary">
						Daily raid 2X
					</Badge>
				</TapHint>
			) : null}
			{s?.seeding ? (
				<TapHint tip="Seeding: few players on it, so everyone earns 50% more XP.">
					<Badge
						className={cn(row.humans === 0 && "opacity-60")}
						variant="outline"
					>
						+50% XP
					</Badge>
				</TapHint>
			) : null}
		</>
	);
}

/** The sponsor in a narrow list: a line across the row, as the name's column is
 * too small for the chip. */
function SponsorLine({ sponsor }: { sponsor: Row["server"]["sponsor"] }) {
	return sponsor ? (
		<div className="col-span-full flex @3xl:hidden min-w-0">
			<SponsorChip sponsor={sponsor} />
		</div>
	) : null;
}

/**
 * What is on: the map, for how long, the mission, the wave, what is next. On a
 * phone it is a line of its own beside the ping, from the row's left edge:
 * under the name it had room for one or two words a line (#994). An idle
 * server plays no rounds: its round status ("Setup") would say nothing.
 */
function MapLine({
	className,
	row,
	statusKnown,
}: {
	className: string;
	row: Row;
	statusKnown: boolean;
}) {
	const { server } = row;
	const s = server.state;
	if (!s) {
		return (
			<p className={cn("wrap-anywhere min-w-0 text-xs", className)}>
				{statusKnown ? "Offline" : "Status unknown"}
				{server.lastHeartbeatAt ? (
					<>
						{" "}
						· last seen <RelativeTime date={server.lastHeartbeatAt} />
					</>
				) : null}
			</p>
		);
	}
	const wave =
		s.currentWave !== 0 || s.totalWaves !== 0
			? `Wave ${s.currentWave} / ${s.totalWaves}`
			: "";
	// A map's own mission has the map's name, which is said already.
	const mission = s.mission && s.missionName !== s.mapName ? s.missionName : "";
	const status = row.mode.key === "idle" ? "" : s.status;
	return (
		<p
			className={cn(
				"wrap-anywhere min-w-0 text-muted-foreground text-xs",
				className
			)}
		>
			<Link
				className="hover:text-foreground hover:underline"
				href={mapHref(s.map)}
			>
				{s.mapName}
			</Link>
			<TimeOnMap since={s.mapSince} />
			{[mission, wave, status]
				.filter(Boolean)
				.map((part) => ` · ${part}`)
				.join("")}
			<NextMap map={s.nextMap} />
		</p>
	);
}

/** One server: where, what is on, who is on it, your ping, and the way in. */
export function ServerRow({
	row,
	onPick,
	thumbnails,
	favorites,
	quietPing = false,
	statusKnown = false,
}: {
	row: Row;
	/** The list explains a missing ping once above the rows (#942). */
	quietPing?: boolean;
	/**
	 * The lobby: the name puts this server on the stage instead of opening its
	 * page. One that is down has no place there: its name opens the page.
	 */
	onPick?: (row: Row) => void;
	/** Staff map thumbnails by map (use-map-thumbnails.ts), for the cover. */
	thumbnails?: ReadonlyMap<string, string>;
	/** The player's favourites: a star leads the row (none without). */
	favorites?: ListFavorites;
	/** The status check runs: a server without a state is down, and Join says so. */
	statusKnown?: boolean;
}) {
	const { data: viewer } = useMe();
	const { server } = row;
	const s = server.state;
	const dead = !s;
	const rotation = useRotations().get(server.serverId);
	const place = serverPlace(server);
	return (
		<li
			className={cn(
				"server-row grid grid-cols-[minmax(0,1fr)_auto] items-center @3xl:gap-x-4 gap-x-3 gap-y-2.5 px-4 py-3",
				ROW_GRID,
				dead && "text-muted-foreground"
			)}
			data-mode={row.mode.key}
		>
			<div className="@3xl:order-1 @md:col-span-1 col-span-full flex min-w-0 items-center gap-3">
				{favorites ? (
					<FavoriteStar
						className="-my-1.5 -mr-1.5 @3xl:-mr-1 -ml-3 @3xl:-ml-2"
						on={favorites.ids.has(server.serverId)}
						seed={{ address: server.address, name: serverName(server) }}
						serverId={server.serverId}
						signedIn={favorites.signedIn}
					/>
				) : null}
				<MapPicture
					className={cn(
						"hidden aspect-video w-16 shrink-0 rounded-md sm:block",
						dead && "opacity-50 grayscale"
					)}
					cover={coverOf(server, thumbnails)}
					height={36}
					map={s?.map}
					mode={row.mode.key}
					width={64}
				/>
				<div className="min-w-0">
					<div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
						<TapHint
							label={`${place}, server ${server.id}`}
							tip={
								<>
									{place} · server {server.id}
								</>
							}
						>
							<Flag className="h-3.5 w-[21px]" code={serverFlag(server)} />
						</TapHint>
						{s?.locked ? (
							<TapHint
								label="Locked"
								tip="This server is locked with a password"
							>
								<LockIcon className="size-3.5 text-warning" />
							</TapHint>
						) : null}
						{onPick && s ? (
							<button
								className="wrap-anywhere min-h-6 min-w-0 max-w-full rounded-sm text-left font-medium text-[15px] outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
								onClick={() => onPick(row)}
								type="button"
							>
								{serverName(server)}
							</button>
						) : (
							<Link
								className="wrap-anywhere min-w-0 max-w-full font-medium text-[15px] hover:underline"
								href={serverHref(server) as Route}
							>
								{serverName(server)}
							</Link>
						)}
						<Badges row={row} />
						{rotation && s ? (
							<PlaylistButton rotation={rotation} server={server} />
						) : null}
					</div>
					<MapLine
						className="@md:block hidden"
						row={row}
						statusKnown={statusKnown}
					/>
				</div>
			</div>
			<MapLine className="@md:hidden" row={row} statusKnown={statusKnown} />

			<div className="@3xl:order-4">
				{dead ? null : (
					<PingMeter
						className="@3xl:justify-start justify-end"
						ping={row.ping}
						quiet={quietPing}
					/>
				)}
			</div>

			<SponsorLine sponsor={server.sponsor} />

			{dead ? <div className="@3xl:order-3" /> : <Seats row={row} />}

			<div className="@3xl:order-5 flex items-center justify-end gap-1">
				<ConnectButton
					href={server.connectUrl}
					label={serverName(server)}
					noWay={noWayIn(server, {
						statusKnown,
						steamId: viewer?.profile?.steamId,
					})}
					size="sm"
					text="Join"
				/>
				<CopyAddressButton address={server.address} />
				{onPick ? (
					<Button
						aria-label={`Open the page of ${serverName(server)}`}
						nativeButton={false}
						render={<Link href={serverHref(server) as Route} />}
						size="icon-xs"
						variant="ghost"
					>
						<ArrowRightIcon />
					</Button>
				) : (
					<ServerInfoButton server={server} />
				)}
			</div>
		</li>
	);
}

/** The column names above the rows (wide lists; a narrow row labels itself). */
export function ServerListHeader() {
	return (
		<div
			aria-hidden="true"
			className={cn(
				"@3xl:grid hidden items-center gap-x-4 px-4 pt-3 pb-1 font-medium text-muted-foreground text-xs",
				ROW_GRID
			)}
		>
			<span>Server</span>
			<span>Players</span>
			<span>Your ping</span>
			<span />
		</div>
	);
}
