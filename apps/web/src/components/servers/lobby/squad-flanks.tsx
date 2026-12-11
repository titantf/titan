"use client";

import { cn } from "@hype/ui/lib/utils";
import { UserPlusIcon } from "lucide-react";
import Link from "next/link";

import { profileHref } from "@/components/core/user-chip";
import { isTfClass } from "@/lib/class-avatar";

import { ClassIcon, PlayerFace } from "../player-faces";
import type { LivePlayer } from "../types";
import { titleCase } from "../utils";
import { flankPlace } from "./lobby-model";

const teamWord = (p: LivePlayer) =>
	p.team === "spectator" ? "spectating" : p.team.toUpperCase();

/** "Bonk Boy, Scout, BLU": what a flank says to a screen reader. */
const mateLabel = (p: LivePlayer) =>
	`${p.name}, ${isTfClass(p.className) ? titleCase(p.className) : "no class yet"}, ${teamWord(p)}. Open profile`;

function Mate({ player }: { player: LivePlayer }) {
	return (
		<Link
			aria-label={mateLabel(player)}
			className="lobby-mate"
			data-team={player.team}
			href={profileHref(player.steamId)}
			prefetch={false}
		>
			<span aria-hidden="true" className="lobby-mate-figure">
				{isTfClass(player.className) ? (
					<ClassIcon
						className="lobby-class-picture"
						tfClass={player.className}
					/>
				) : null}
				<PlayerFace className="lobby-mate-face" player={player} size="lg" />
			</span>
			<span aria-hidden="true" className="lobby-mate-name">
				{player.name}
			</span>
		</Link>
	);
}

function OpenSlot() {
	return (
		<span className="lobby-mate lobby-mate-open">
			<span aria-hidden="true" className="lobby-mate-figure">
				<UserPlusIcon className="size-6" />
			</span>
			<span className="lobby-mate-name">Open slot, join to fill it</span>
		</span>
	);
}

/**
 * The squad around YOU, Fortnite's party slots: up to two people on each
 * side, smaller and a step back, drawn as their class picture with their
 * Steam face, name and team colour (not as live 3D: a page holds at most
 * three WebGL figures). A slot nobody fills is a quiet open slot. A press
 * opens that player's profile. A change of people fades in.
 */
export function SquadFlanks({
	slots,
	side,
}: {
	/** From `flankSlots` (four, null = open). */
	slots: readonly (LivePlayer | null)[];
	side: "left" | "right";
}) {
	const mine = slots
		.map((player, index) => ({ index, player, ...flankPlace(index) }))
		.filter((s) => s.side === side)
		// The outer one stands farthest from the middle: first on the left.
		.sort(
			(a, b) => (Number(b.outer) - Number(a.outer)) * (side === "left" ? 1 : -1)
		);
	return (
		<ul className={cn("lobby-flank", `lobby-flank-${side}`)}>
			{mine.map(({ index, outer, player }) => (
				<li
					className="lobby-flank-slot"
					data-outer={outer ? "" : undefined}
					key={player ? player.steamId : `open-${index}`}
				>
					{player ? <Mate player={player} /> : <OpenSlot />}
				</li>
			))}
		</ul>
	);
}

/** The phone's squad: four faces in a row under the player's name. */
export function SquadFaces({
	slots,
}: {
	slots: readonly (LivePlayer | null)[];
}) {
	return (
		<ul aria-label="Players on this server" className="lobby-squad-faces">
			{slots.map((player, index) =>
				player ? (
					<li key={player.steamId}>
						<Link
							aria-label={mateLabel(player)}
							className="block rounded-full outline-none focus-visible:ring-2 focus-visible:ring-white"
							href={profileHref(player.steamId)}
							prefetch={false}
						>
							<PlayerFace player={player} size="lg" />
						</Link>
					</li>
				) : (
					// biome-ignore lint/suspicious/noArrayIndexKey: open slots are places, not people
					<li className="lobby-squad-open" key={`open-${index}`}>
						<span className="sr-only">Open slot, join to fill it</span>
					</li>
				)
			)}
		</ul>
	);
}
