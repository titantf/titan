import { plainText } from "@hype/contracts/colour-codes";
import {
	ArrowDownCircleIcon,
	ArrowUpCircleIcon,
	CrownIcon,
	GiftIcon,
	PinIcon,
	SwordsIcon,
	Trash2Icon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { LevelNum, Num } from "@/components/core/num";
import { ItemTile } from "@/components/items/item-tile";
import { PlayerLevel } from "@/components/player/player-level";
import { ReadFlairName } from "@/components/player/read-flair-name";
import { PlayerLink } from "@/components/social/profile-hover";
import { qualityTextColor } from "@/lib/name-color";

import { MedalDisc, PlayerFace } from "../parts";
import type { ActivityEntry, HqPlayer } from "../types";
import { MEDAL_NAMES, RANK_NAMES as RANK } from "../words";

const ICON = "size-6 shrink-0 rounded-full bg-tint-strong p-1";

/** A player in a line: the name, with the profile behind it, and the level. */
function Who({ player }: { player: HqPlayer }) {
	const name = (
		<ReadFlairName
			className="font-semibold"
			nameColor={player.nameColor}
			steamId={player.steamId}
		>
			{player.name}
		</ReadFlairName>
	);
	return player.steamId ? (
		<>
			<PlayerLink className="hover:underline" steamId={player.steamId}>
				{name}
			</PlayerLink>{" "}
			<PlayerLevel
				className="align-middle"
				marks="contributor"
				steamId={player.steamId}
			/>
		</>
	) : (
		name
	);
}

/** "through Vex's invite", "with Vex's invite link": how a player came in. */
function joinNote({
	by,
	via,
}: Extract<ActivityEntry, { kind: "joined" }>): string {
	switch (via) {
		case "invite":
			return by ? `, invited by ${by.name}` : " with an invite";
		case "link":
			return by ? ` through a link by ${by.name}` : " through an invite link";
		case "request":
			return by ? `, accepted by ${by.name}` : "";
		default:
			return "";
	}
}

/** What happened to a member, done by an Officer or the Guildmaster. */
const RANK_WORDS = {
	demoted: `is a ${RANK.member} again`,
	kicked: "was removed from the guild",
	promoted: `is now an ${RANK.officer}`,
} as const;

const RANK_ICONS = {
	demoted: <ArrowDownCircleIcon aria-hidden="true" className={ICON} />,
	kicked: null,
	promoted: <ArrowUpCircleIcon aria-hidden="true" className={ICON} />,
} as const;

/** Lines about one player joining, leaving or owning the guild. */
const PLAIN_WORDS = {
	founded: "founded the guild",
	left: "left the guild",
	owner: `is the new ${RANK.owner}`,
} as const;

interface LineParts {
	icon: ReactNode;
	text: ReactNode;
}

/**
 * A drop line: the tile opens the card of the copy that was found (hover,
 * keyboard focus or a long press).
 */
function dropParts(entry: Extract<ActivityEntry, { kind: "drop" }>): LineParts {
	const { how, item, player } = entry;
	return {
		icon: item.image ? (
			<ItemTile item={item} size={24} />
		) : (
			<PlayerFace player={player} />
		),
		text: (
			<>
				<Who player={player} /> {how === "unbox" ? "unboxed" : "found"}{" "}
				<b
					className="font-semibold"
					style={{ color: qualityTextColor(item.quality) }}
				>
					{item.quality} {plainText(item.name)}
				</b>
			</>
		),
	};
}

/** Names in one line of the log; the rest is a number. */
const NAMED = 3;

/** "Fancy Hat", "Fancy Hat, Scarf and 4 more". */
function namesLine(items: readonly string[]): string {
	const names = items.map(plainText);
	const rest = names.length - NAMED;
	return rest > 0
		? `${names.slice(0, NAMED).join(", ")} and ${rest} more`
		: names.join(", ");
}

/** The small picture and the sentence of one line of the guild log. */
export function logLine(entry: ActivityEntry): LineParts {
	switch (entry.kind) {
		case "added":
			return {
				icon: <PlayerFace player={entry.player} />,
				text: (
					<>
						<Who player={entry.player} /> added <Num value={entry.amount} />{" "}
						{entry.unit} to {entry.contract}
					</>
				),
			};
		case "medal":
			return {
				icon: <MedalDisc className="size-6" medal={entry.medal} />,
				text: (
					<>
						<b className="font-semibold">{MEDAL_NAMES[entry.medal]} reached</b>{" "}
						on {entry.contract}
					</>
				),
			};
		case "joined":
			return {
				icon: <PlayerFace player={entry.player} />,
				text: (
					<>
						<Who player={entry.player} /> joined the guild
						{joinNote(entry)}
					</>
				),
			};
		case "founded":
		case "left":
		case "owner":
			return {
				icon:
					entry.kind === "owner" ? (
						<CrownIcon aria-hidden="true" className={ICON} />
					) : (
						<PlayerFace player={entry.player} />
					),
				text: (
					<>
						<Who player={entry.player} /> {PLAIN_WORDS[entry.kind]}
					</>
				),
			};
		case "demoted":
		case "kicked":
		case "promoted":
			return {
				icon: RANK_ICONS[entry.kind] ?? <PlayerFace player={entry.player} />,
				text: (
					<>
						<Who player={entry.player} /> {RANK_WORDS[entry.kind]}
						{entry.by ? (
							<span className="text-muted-foreground">
								{" "}
								(by {entry.by.name})
							</span>
						) : null}
					</>
				),
			};
		case "post_removed":
			return {
				icon: <Trash2Icon aria-hidden="true" className={ICON} />,
				text: (
					<>
						{entry.by ? (
							<>
								<Who player={entry.by} /> removed a post by{" "}
							</>
						) : (
							"Removed a post by "
						)}
						<Who player={entry.player} />
					</>
				),
			};
		case "drop":
			return dropParts(entry);
		case "giveaway":
		case "giveaway_won":
			return {
				icon: <GiftIcon aria-hidden="true" className={ICON} />,
				text: (
					<>
						<Who player={entry.player} />{" "}
						{entry.kind === "giveaway" ? "started" : "won"} the giveaway{" "}
						<Link
							className="font-semibold hover:underline"
							href={`/arcade/giveaways/${entry.giveaway.number}` as Route}
						>
							{plainText(entry.giveaway.title)}
						</Link>
						{entry.kind === "giveaway" && entry.giveaway.fromPool
							? " from the prize pool"
							: null}
					</>
				),
			};
		case "pool_added":
			return {
				icon: <GiftIcon aria-hidden="true" className={ICON} />,
				text: (
					<>
						<Who player={entry.player} /> added{" "}
						<b className="font-semibold">{namesLine(entry.items)}</b> to the
						prize pool
					</>
				),
			};
		case "picked":
		case "pinned":
			return {
				icon: <PinIcon aria-hidden="true" className={ICON} />,
				text: (
					<>
						<Who player={entry.player} />{" "}
						{entry.kind === "picked" ? "picked" : "pinned"} {entry.contract}
					</>
				),
			};
		case "level":
			return {
				icon: <ArrowUpCircleIcon aria-hidden="true" className={ICON} />,
				text: (
					<>
						<b className="font-semibold">
							Level <LevelNum value={entry.level} />
						</b>
						: {entry.unlock} unlocked
					</>
				),
			};
		default:
			return {
				icon: <SwordsIcon aria-hidden="true" className={ICON} />,
				text: entry.ahead ? (
					<>
						The guild <b className="font-semibold">took the lead</b> over [
						{entry.rival}]
					</>
				) : (
					<>
						[{entry.rival}] <b className="font-semibold">took the lead</b>
					</>
				),
			};
	}
}
