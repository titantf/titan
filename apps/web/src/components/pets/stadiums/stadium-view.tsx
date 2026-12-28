"use client";

import { STADIUM, stadiumStrengthPct } from "@hype/contracts/pets/stadiums";
import type {
	StadiumDetail,
	StadiumFight,
	StadiumPet,
} from "@hype/contracts/pets/stadiums-api";
import { Button } from "@hype/ui/components/button";
import Link from "next/link";
import { useState } from "react";

import { MapPicture } from "@/components/servers/map-picture";
import { RelativeTime } from "@/components/site/relative-time";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { PlayerCell } from "@/components/stats/player-cell";
import { TimeLeft } from "@/components/supply/time-left";
import { countLabel, formatCreditsFull } from "@/lib/format";

import { GuardActions } from "./stadium-guard";
import { HolderName, StadiumPetPicture } from "./stadium-holder";
import { Battles, History, Rounds } from "./stadium-log";
import { StadiumTeam } from "./stadium-team";
import {
	BATTLE_TERMS,
	familyName,
	fightLine,
	STADIUM_TERMS,
	type StadiumHelp,
	stadiumMove,
} from "./stadium-words";
import { useChallenge, usePlacePet, useStadium } from "./stadiums-api";

function Guard({
	guard,
	last,
	map,
	now,
	onHome,
}: {
	guard: StadiumPet;
	last: boolean;
	map: string;
	now: string;
	onHome: () => void;
}) {
	const { food, homeAt, mine, pet, player, power } = guard;
	return (
		<li className="flex gap-3">
			<StadiumPetPicture
				className="w-20 shrink-0 self-start rounded-xl bg-tint p-1.5"
				pet={pet}
			/>
			<div className="min-w-0 flex-1 space-y-1 text-sm">
				<p className="break-words font-semibold">{familyName(pet)}</p>
				{player ? <PlayerCell player={player} /> : null}
				<p className="text-muted-foreground">
					Strength {power}, {Math.round(food)}% food
					{food < 100 ? ` (fights at ${stadiumStrengthPct(food)}%)` : ""}
				</p>
				<p className="text-muted-foreground">
					Goes home in <TimeLeft onDone={onHome} serverNow={now} to={homeAt} />
				</p>
				{mine ? <GuardActions guard={guard} last={last} map={map} /> : null}
			</div>
		</li>
	);
}

function Outcome({ fight, name }: { fight: StadiumFight; name: string }) {
	return (
		<div className="space-y-2 rounded-xl bg-tint p-3" role="status">
			<p className="font-semibold">
				{fight.won ? `You took ${name}` : "You lost this one"}
			</p>
			<p className="text-sm">{fightLine(fight)}.</p>
			<Rounds rounds={fight.rounds} />
		</div>
	);
}

/** The way on for a player who can't take part yet. */
function Help({ help, map }: { help: StadiumHelp; map: string }) {
	return help === "sign-in" ? (
		<SteamSignInButton
			callbackURL={`/pets/stadiums/${encodeURIComponent(map)}`}
		/>
	) : (
		<Button
			nativeButton={false}
			render={<Link href="/servers" />}
			size="sm"
			variant="outline"
		>
			See the servers
		</Button>
	);
}

/** What the player can do here, or why not now. */
function Moves({
	onChange,
	stadium,
}: {
	/** A wait is over: ask the server again. */
	onChange: () => void;
	stadium: StadiumDetail;
}) {
	const { map, name, now, you } = stadium;
	const [fight, setFight] = useState<StadiumFight | null>(null);
	const place = usePlacePet(map);
	const challenge = useChallenge(map, (answer) => setFight(answer.fight));
	const move = stadiumMove(stadium);
	const fights = move.kind === "challenge";
	return (
		<section className="space-y-4 rounded-3xl bg-card p-3 sm:p-6">
			<h2 className="font-semibold text-xl">
				{fights ? "Challenge the holder" : "Take part"}
			</h2>
			{fight ? <Outcome fight={fight} name={name} /> : null}
			{move.kind === "wait" ? (
				<p className="text-sm">
					{move.text}{" "}
					<TimeLeft onDone={onChange} serverNow={now} to={move.until} />.
				</p>
			) : null}
			{move.kind === "no" ? <p className="text-sm">{move.text}</p> : null}
			{move.kind === "no" && move.help ? (
				<Help help={move.help} map={map} />
			) : null}
			{fights || move.kind === "enter" ? (
				<StadiumTeam
					busy={challenge.isPending || place.isPending}
					fight={fights}
					key={move.kind}
					onSend={(petIds, onDone) => {
						const [petId = ""] = petIds;
						if (fights) {
							challenge.mutate({ petIds }, { onSuccess: onDone });
						} else {
							place.mutate({ petId }, { onSuccess: onDone });
						}
					}}
				/>
			) : null}
			{fights ? <p className="text-sm">{BATTLE_TERMS}</p> : null}
			<p className="text-sm">{STADIUM_TERMS}</p>
			<p className="text-muted-foreground text-xs">
				While a pet guards a stadium you can't wear, trade, sell, breed or
				release it. No pet is ever lost.{" "}
				<Link
					className="underline underline-offset-2"
					href="/docs/economy/pet-stadiums"
				>
					How stadiums work
				</Link>
			</p>
			{you ? (
				<p className="text-muted-foreground text-xs">
					Your pets earned {formatCreditsFull(you.todayCents)} of{" "}
					{formatCreditsFull(STADIUM.dayCents)} today. It is paid after the day
					ends at 00:00 UTC.
				</p>
			) : null}
		</section>
	);
}

/** One stadium (#3613): who holds it, what the player can do, and its past. */
export function StadiumView({ initial }: { initial: StadiumDetail }) {
	const answer = useStadium(initial);
	const stadium = answer.data;
	const { defenders, heldSince, holder, now } = stadium;
	const again = () => {
		answer.refetch();
	};
	return (
		<div className="space-y-4">
			<section className="overflow-hidden rounded-3xl bg-card">
				<MapPicture
					className="aspect-video max-h-64 w-full"
					map={stadium.file}
					px={1200}
				/>
				<div className="space-y-4 p-3 sm:p-6">
					{holder ? (
						<div className="space-y-1">
							<h2 className="font-semibold text-xl">Held by</h2>
							<HolderName holder={holder} />
							{heldSince ? (
								<p className="text-muted-foreground text-sm">
									Taken <RelativeTime date={heldSince} past withTitle />
								</p>
							) : null}
						</div>
					) : (
						<div className="space-y-1">
							<h2 className="font-semibold text-xl">Nobody holds it</h2>
							<p className="text-muted-foreground text-sm">
								The first player on this map who puts a pet in takes it.
							</p>
						</div>
					)}
					{defenders.length > 0 ? (
						<ul
							aria-label="The pets that guard it"
							className="grid gap-4 sm:grid-cols-2"
						>
							{defenders.map((guard) => (
								<Guard
									guard={guard}
									key={guard.pet.serial}
									last={defenders.length === 1}
									map={stadium.map}
									now={now}
									onHome={again}
								/>
							))}
						</ul>
					) : null}
					<p className="text-muted-foreground text-sm">
						{stadium.playing > 0
							? `${countLabel(stadium.playing, "player")} on this map now.`
							: "Nobody plays this map now."}
					</p>
				</div>
			</section>
			<Moves onChange={again} stadium={stadium} />
			<div className="grid gap-4 lg:grid-cols-2">
				<Battles battles={stadium.battles} />
				<History history={stadium.history} now={now} />
			</div>
		</div>
	);
}
