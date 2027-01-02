import { STADIUM } from "@hype/contracts/pets/stadiums";
import type {
	StadiumGuildRank,
	StadiumRow,
	StadiumsResponse,
} from "@hype/contracts/pets/stadiums-api";
import { Badge } from "@hype/ui/components/badge";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { MapIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { MapPicture } from "@/components/servers/map-picture";
import { RelativeTime } from "@/components/site/relative-time";
import { countLabel, formatCreditsFull } from "@/lib/format";

import { HolderName, StadiumPetPicture } from "./stadium-holder";
import { familyName, stadiumMode } from "./stadium-words";

/** One map: its picture, who holds it and since when, and the first pet. */
export function StadiumCard({ row }: { row: StadiumRow }) {
	const { file, heldSince, holder, lead, map, name, pets, playing, today } =
		row;
	return (
		<li className="flex min-w-0 flex-col overflow-hidden rounded-2xl bg-card">
			<Link
				className="group relative block outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
				href={`/pets/stadiums/${encodeURIComponent(map)}`}
				prefetch={false}
			>
				<MapPicture className="aspect-video w-full" map={file} />
				{today ? (
					<Badge className="absolute top-2 left-2">Double credits today</Badge>
				) : null}
				{lead ? (
					<StadiumPetPicture
						className="absolute right-2 bottom-2 w-16 rounded-xl bg-card p-1"
						pet={lead}
					/>
				) : null}
				<h3 className="px-3 pt-3 font-semibold group-hover:underline">
					{name}
				</h3>
				<p className="px-3 text-muted-foreground text-xs">{stadiumMode(map)}</p>
			</Link>
			<div className="space-y-1 p-3 pt-1 text-sm">
				{holder ? (
					<>
						<HolderName holder={holder} />
						<p className="text-muted-foreground text-xs">
							{lead ? `${familyName(lead)} leads ` : ""}
							{countLabel(pets, "pet")}
							{heldSince ? (
								<>
									, taken <RelativeTime date={heldSince} past />
								</>
							) : null}
						</p>
					</>
				) : (
					<p className="text-muted-foreground">Free. The first pet takes it.</p>
				)}
				<p className="text-muted-foreground text-xs">
					{playing > 0
						? `${countLabel(playing, "player")} on this map now`
						: "Nobody on this map now"}
				</p>
			</div>
		</li>
	);
}

const Cards = ({ rows }: { rows: readonly StadiumRow[] }) => (
	<ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
		{rows.map((row) => (
			<StadiumCard key={row.map} row={row} />
		))}
	</ul>
);

/** The guilds that held stadiums for the most hours. */
export function GuildRanking({
	guilds,
}: {
	guilds: readonly StadiumGuildRank[];
}) {
	return (
		<section className="space-y-3 rounded-3xl bg-card p-3 sm:p-6">
			<h2 className="font-semibold text-xl">Best guilds, last 30 days</h2>
			{guilds.length > 0 ? (
				<ol className="space-y-2 text-sm">
					{guilds.map(({ guild, held, hours }, at) => (
						<li
							className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1"
							key={guild.id}
						>
							<span className="flex min-w-0 items-center gap-3">
								<span className="w-5 shrink-0 text-right text-muted-foreground tabular-nums">
									{at + 1}
								</span>
								<HolderName holder={{ guild, player: null }} />
							</span>
							<span className="text-muted-foreground tabular-nums max-sm:pl-8">
								{countLabel(hours, "hour")}, holds {held} now
							</span>
						</li>
					))}
				</ol>
			) : (
				<p className="text-muted-foreground text-sm">
					No guild has held a stadium yet.
				</p>
			)}
		</section>
	);
}

/** Every stadium (#3613): the player's own first, then all of them. */
export function StadiumsView({
	data,
	q,
	search,
}: {
	data: StadiumsResponse;
	q: string;
	/** The search box, over the list it searches. */
	search: ReactNode;
}) {
	const { guilds, here, mine, rows, todayCents } = data;
	const now = [...mine, ...rows].find(({ map }) => map === here);
	return (
		<div className="space-y-6">
			{here ? (
				<p className="rounded-2xl bg-card p-3 text-sm sm:px-6">
					You are on {now?.name ?? "a map with a stadium"} now.{" "}
					<Link
						className="font-semibold underline underline-offset-2"
						href={`/pets/stadiums/${encodeURIComponent(here)}`}
						prefetch={false}
					>
						Go to its stadium
					</Link>
				</p>
			) : null}
			{mine.length > 0 && !q ? (
				<section className="space-y-3">
					<h2 className="font-semibold text-xl">Yours</h2>
					<p className="text-muted-foreground text-sm">
						Your pets earned {formatCreditsFull(todayCents)} of{" "}
						{formatCreditsFull(STADIUM.dayCents)} today.
					</p>
					<Cards rows={mine} />
				</section>
			) : null}
			<section className="space-y-3">
				<h2 className="font-semibold text-xl">All stadiums</h2>
				{search}
				{rows.length > 0 ? (
					<Cards rows={rows} />
				) : (
					<Empty className="rounded-xl bg-tint">
						<EmptyHeader>
							<MapIcon className="mx-auto size-8 text-muted-foreground" />
							<EmptyTitle>{q ? "No map found" : "No stadiums"}</EmptyTitle>
							<EmptyDescription>
								{q ? `No map matches "${q}".` : "No map has a stadium now."}
							</EmptyDescription>
						</EmptyHeader>
					</Empty>
				)}
			</section>
			{q ? null : <GuildRanking guilds={guilds} />}
		</div>
	);
}
