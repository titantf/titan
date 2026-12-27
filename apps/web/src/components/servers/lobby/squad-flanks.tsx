"use client";

import { cn } from "@hype/ui/lib/utils";
import { UserPlusIcon } from "lucide-react";
import { type RefObject, useEffect, useRef, useState } from "react";
import { PlayerRole } from "@/components/player/player-level";
import { PlayerLink } from "@/components/social/profile-hover";
import { WornLook3D } from "@/components/worn-look/worn-look-3d";
import { isTfClass } from "@/lib/class-avatar";
import { PlayerFace } from "../player-faces";
import type { LivePlayer } from "../types";
import { titleCase } from "../utils";
import { ClassPortrait } from "./class-portrait";
import { lobbyModels } from "./lobby-look";
import { flankPlace } from "./lobby-model";
import "@/servers-list.css";

const teamWord = (p: LivePlayer) =>
	p.team === "spectator" ? "spectating" : p.team.toUpperCase();

/** Your party on the stage instead of the people of a server (#2202). */
export interface SquadParty {
	/** Where a member stands: "Ready". */
	lineOf: (steamId: string) => string;
	/** An open place invites somebody. */
	onInvite: () => void;
}

/** "Bonk Boy, Scout, BLU": what a flank says to a screen reader. */
const mateLabel = (p: LivePlayer, party: SquadParty | undefined) =>
	party
		? `${p.name}, ${party.lineOf(p.steamId)}. Open profile`
		: `${p.name}, ${isTfClass(p.className) ? titleCase(p.className) : "no class yet"}, ${teamWord(p)}. Open profile`;

const INVITE = "Invite to your party";

/** The stage width the flanks need: 64rem, as in servers-play.css. */
const WIDE = 1024;

/**
 * Whether the stage around `ref` is wide enough for the flanks, or null
 * before the first look. Only the squad that shows loads models.
 */
function useWide(ref: RefObject<HTMLElement | null>): boolean | null {
	const [wide, setWide] = useState<boolean | null>(null);
	useEffect(() => {
		const stage = ref.current?.closest(".play-hero");
		if (!stage || typeof ResizeObserver === "undefined") {
			return;
		}
		const observer = new ResizeObserver(([entry]) => {
			if (entry) {
				setWide(entry.contentRect.width >= WIDE);
			}
		});
		observer.observe(stage);
		return () => observer.disconnect();
	}, [ref]);
	return wide;
}

/**
 * A player on the server as their own class: the live 3D model in their
 * team's colours (the whole squad and YOU share one WebGL context), with
 * their class portrait while it loads or when it cannot be drawn. A player
 * with no class yet has no figure: their face says who they are.
 */
function MateFigure({
	player,
	live3d,
}: {
	player: LivePlayer;
	/** Draw the model (the models are served and this squad shows). */
	live3d: boolean;
}) {
	if (!isTfClass(player.className)) {
		return null;
	}
	const team = player.team === "blu" ? "blu" : "red";
	const portrait = (
		<ClassPortrait
			className="lobby-mate-model"
			team={team}
			tfClass={player.className}
		/>
	);
	const models = live3d
		? lobbyModels({ class: player.className, items: [], team })
		: null;
	return models ? (
		<WornLook3D
			className="lobby-mate-model"
			fallback={portrait}
			models={models}
			shared
			turn="sway"
		/>
	) : (
		portrait
	);
}

function Mate({
	player,
	party,
	live3d,
}: {
	player: LivePlayer;
	party: SquadParty | undefined;
	live3d: boolean;
}) {
	return (
		<PlayerLink
			aria-label={mateLabel(player, party)}
			className="lobby-mate"
			data-team={player.team}
			steamId={player.steamId}
		>
			<span aria-hidden="true" className="lobby-mate-figure">
				<MateFigure live3d={live3d} player={player} />
				<PlayerFace className="lobby-mate-face" player={player} size="lg" />
			</span>
			<span
				aria-hidden="true"
				className="flex max-w-full items-center justify-center gap-1"
			>
				<span className="lobby-mate-name">{player.name}</span>
				<PlayerRole marks="icon" steamId={player.steamId} />
			</span>
			{party ? (
				<span aria-hidden="true" className="-mt-1 text-xs opacity-85">
					{party.lineOf(player.steamId)}
				</span>
			) : null}
		</PlayerLink>
	);
}

function OpenSlot({ party }: { party: SquadParty | undefined }) {
	return party ? (
		<button
			aria-label={INVITE}
			className="lobby-mate lobby-mate-open"
			onClick={party.onInvite}
			type="button"
		>
			<span aria-hidden="true" className="lobby-mate-figure">
				<UserPlusIcon className="size-5" />
			</span>
			<span aria-hidden="true" className="lobby-mate-name">
				Invite
			</span>
		</button>
	) : (
		<span className="lobby-mate lobby-mate-open">
			<span aria-hidden="true" className="lobby-mate-figure">
				<UserPlusIcon className="size-5" />
			</span>
			<span className="lobby-mate-name">Open slot</span>
		</span>
	);
}

/**
 * The squad around YOU, Fortnite's party slots: your party, or the people on
 * the card's server. Up to two on each
 * side, smaller and a step back, each as their own class model in their
 * team's colours with their Steam face and name. A slot nobody fills is a
 * quiet open slot. A press opens that player's profile. A change of people
 * fades in. Wide screens only; the phone has `SquadFaces`.
 */
export function SquadFlanks({
	slots,
	side,
	party,
	live3d,
}: {
	party?: SquadParty;
	/** Four, null = open. */
	slots: readonly (LivePlayer | null)[];
	side: "left" | "right";
	/** The converted models are served (TF2_ASSETS_DIR is set). */
	live3d: boolean;
}) {
	const ref = useRef<HTMLUListElement>(null);
	const wide = useWide(ref);
	const mine = slots
		.map((player, index) => ({ index, player, ...flankPlace(index) }))
		.filter((s) => s.side === side)
		// The outer one stands farthest from the middle: first on the left.
		.sort(
			(a, b) => (Number(b.outer) - Number(a.outer)) * (side === "left" ? 1 : -1)
		);
	return (
		<ul className={cn("lobby-flank", `lobby-flank-${side}`)} ref={ref}>
			{mine.map(({ index, outer, player }) => (
				<li
					className="lobby-flank-slot"
					data-outer={outer ? "" : undefined}
					key={player ? player.steamId : `open-${index}`}
				>
					{player ? (
						<Mate
							live3d={live3d && wide === true}
							party={party}
							player={player}
						/>
					) : (
						<OpenSlot party={party} />
					)}
				</li>
			))}
		</ul>
	);
}

/**
 * The phone's squad, under the player's name: a row of small figures, each
 * the player's own class model with their face at its feet.
 */
export function SquadFaces({
	slots,
	party,
	live3d,
}: {
	party?: SquadParty;
	slots: readonly (LivePlayer | null)[];
	/** The converted models are served (TF2_ASSETS_DIR is set). */
	live3d: boolean;
}) {
	const ref = useRef<HTMLUListElement>(null);
	const wide = useWide(ref);
	return (
		<ul
			aria-label={party ? "Your party" : "Players on this server"}
			className="lobby-squad-faces"
			ref={ref}
		>
			{slots.map((player, index) =>
				player ? (
					<li key={player.steamId}>
						<PlayerLink
							aria-label={mateLabel(player, party)}
							className="lobby-squad-mate"
							data-team={player.team}
							steamId={player.steamId}
						>
							<span aria-hidden="true" className="lobby-squad-figure">
								<MateFigure live3d={live3d && wide === false} player={player} />
							</span>
							<PlayerFace
								className="lobby-squad-face"
								player={player}
								size="lg"
							/>
						</PlayerLink>
					</li>
				) : (
					// biome-ignore lint/suspicious/noArrayIndexKey: open slots are places, not people
					<li key={`open-${index}`}>
						{party ? (
							<button
								aria-label={INVITE}
								className="lobby-squad-open"
								onClick={party.onInvite}
								type="button"
							>
								<UserPlusIcon aria-hidden="true" className="size-4" />
							</button>
						) : (
							<span className="lobby-squad-open">
								<UserPlusIcon aria-hidden="true" className="size-4" />
								<span className="sr-only">Open slot</span>
							</span>
						)}
					</li>
				)
			)}
		</ul>
	);
}
