import type { CSSProperties } from "react";

import type { ChapterScene } from "./legends-data";

/** A legend's cut-out from the wall (legends-seven-data.ts), with its size. */
interface Merc {
	height: number;
	name: string;
	src: string;
	width: number;
}

const merc = (slug: string, name: string, width: number): Merc => ({
	height: 1000,
	name,
	src: `/legends/seven/${slug}.webp`,
	width,
});

const JUN = merc("jun", "Jun", 549);
const DUDE = merc("dude", "dude", 713);
const FK456 = merc("fk456", "fk456", 498);
const POOT_MAN = merc("poot-man", "Poot Man", 639);
const LEEROY = merc("leeroy", "Leeroy", 530);
const LECUBON = merc("lecubon", "Lecubon", 779);

interface ArtCopy {
	/** Two or three stamps in the top corner, each a fact from the chapter. */
	stamps: readonly string[];
	/** The big word across the bottom of the poster. */
	word: string;
}

interface Art extends ArtCopy {
	/** The shot's own description; empty when it is only a blurred backdrop. */
	alt: string;
	/** Under the poster: where and when the screenshot was taken. */
	caption: string;
	/** While the festive contracts are open (winter only). */
	festive?: ArtCopy;
	/** The legend stepping out of the frame. */
	merc: Merc;
	/** Which part of the shot stays in the frame. */
	position: string;
	shot: string;
}

/**
 * Each chapter's poster: a real screenshot from a Titan server (the dates
 * are the screenshots' own), cropped clear of names and chat, graded like
 * a printed poster, with one of the seven legends stepping out of it.
 */
const ART: Record<ChapterScene, Art> = {
	launcher: {
		alt: "A covered bridge marked Watch your step on a Titan server",
		caption: "The way in on a Titan server, 6 June 2020",
		merc: LECUBON,
		position: "50% 30%",
		shot: "/legends/art/launcher.webp",
		stamps: ["One app", "No downloads on join"],
		word: "Launch",
	},
	loadout: {
		alt: "",
		caption: "Stage lights on a Titan server, 28 March 2017",
		merc: JUN,
		position: "50% 40%",
		shot: "/legends/art/loadout.webp",
		stamps: ["7 kinds of cosmetics", "Try before you own"],
		word: "Dress up",
	},
	servers: {
		alt: "Heavies dancing at the gate of a full Titan server",
		caption: "A full house on a Titan server, 17 March 2017",
		merc: DUDE,
		position: "0% 70%",
		shot: "/legends/art/servers.webp",
		stamps: ["Your own ping", "Quick join"],
		word: "Ping",
	},
	bounties: {
		alt: "A row of RED Heavies with alarm bubbles over their heads",
		caption: "Someone spotted a Spy, 20 June 2021",
		merc: FK456,
		position: "15% 60%",
		shot: "/legends/art/bounties.webp",
		stamps: ["$0.10 to $100,000", "Type !bounty"],
		word: "Wanted",
	},
	taunts: {
		alt: "BLU Heavies taunting together on a stage of fire",
		caption: "Taunt night on a Titan server, 28 March 2017",
		merc: POOT_MAN,
		position: "10% 55%",
		shot: "/legends/art/taunts.webp",
		stamps: ["26 new", "Type !taunt"],
		word: "125",
	},
	winter: {
		alt: "A Pyro dressed as Santa under a Christmas tree on a Titan server",
		caption: "Christmas on a Titan server, 31 December 2020",
		festive: {
			stamps: [
				"Santa Hat 2026",
				"Five festive contracts",
				"Earned, never sold",
			],
			word: "Snow",
		},
		merc: LEEROY,
		position: "20% 50%",
		shot: "/legends/art/winter.webp",
		stamps: ["1 December to 15 January", "One switch to stop it"],
		word: "Snow",
	},
};

/**
 * A chapter's picture: the screenshot in a tilted frame, stamps and a big
 * word in print colours, and a legend leaning out over the top edge.
 */
export function ChapterArt({
	festiveOpen,
	id,
}: {
	festiveOpen: boolean;
	id: ChapterScene;
}) {
	const art = ART[id];
	const copy = festiveOpen && art.festive ? art.festive : art;
	return (
		<figure className="rotl-art" data-art={id}>
			<div className="rotl-art-pane">
				<div className="rotl-art-frame">
					{/* biome-ignore lint/performance/noImgElement: a screenshot already cut to size. */}
					<img
						alt={art.alt}
						className="rotl-art-shot"
						decoding="async"
						height={800}
						loading="lazy"
						src={art.shot}
						style={{ objectPosition: art.position }}
						width={1200}
					/>
					<span aria-hidden="true" className="rotl-art-dots" />
				</div>
				{/* biome-ignore lint/performance/noImgElement: a cut-out with see-through edges, already sized. */}
				<img
					alt={`${art.merc.name}, one of the seven legends`}
					className="rotl-art-merc"
					decoding="async"
					height={art.merc.height}
					loading="lazy"
					src={art.merc.src}
					width={art.merc.width}
				/>
				<ul aria-label="At a glance" className="rotl-art-stamps">
					{copy.stamps.map((s) => (
						<li key={s}>{s}</li>
					))}
				</ul>
				<p
					aria-hidden="true"
					className="rotl-art-word"
					style={{ "--len": copy.word.length } as CSSProperties}
				>
					{copy.word}
				</p>
			</div>
			<figcaption className="rotl-art-caption">{art.caption}</figcaption>
		</figure>
	);
}
