import { cn } from "cn";
import { useId } from "react";

/**
 * Pack icons for the launcher's content list and the website's Downloads.
 * Each pack wears a real TF2 backpack item (the game's own inventory
 * picture, from public/packs/<key>.webp in each app) on a tile in a TF2
 * item-quality colour, lit from the middle like an item in the backpack.
 * Packs without their own item get a Mann Co. crate with their letter.
 */

export type PackTeam =
	| "blu"
	| "grn"
	| "night"
	| "red"
	| "ylw"
	| "ink"
	| "titan";

/** TF2 item-quality colours, used as tile fills. */
const QUALITY = {
	collectors: "#aa0000",
	community: "#70b04a",
	genuine: "#4d7455",
	haunted: "#38f3ab",
	strange: "#cf6a32",
	unique: "#ffd700",
	unusual: "#8650ac",
	valve: "#a50f79",
	vintage: "#476291",
} as const;

const TITAN = "#4bdeff";

interface PackArt {
	/** Tile colour. */
	fill: string;
	/** The real TF2 item it shows, for people reading the code. */
	item: string;
	team: PackTeam;
}

const ICONS: Record<string, PackArt> = {
	/** Titan Core, the content pack every server uses. */
	core: { fill: QUALITY.vintage, item: "Mann Co. Supply Crate", team: "blu" },
	/** Custom maps. */
	maps: { fill: QUALITY.genuine, item: "Map Stamp (2Fort)", team: "grn" },
	/** Mann vs. Machine. */
	mvm: { fill: QUALITY.collectors, item: "Tour of Duty Ticket", team: "red" },
	/** Every pack bundled: the TF2 game box. */
	ultimate: { fill: QUALITY.unique, item: "Team Fortress 2 box", team: "ylw" },
	/** A HUD: the Strange Parts counter and screen. */
	hud: { fill: QUALITY.strange, item: "Strange Part", team: "night" },
	/** MvM upgrades. */
	upgrades: { fill: QUALITY.haunted, item: "Power Up Canteen", team: "blu" },
	/** The newer MvM upgrade HUD. */
	"mvm-hud": {
		fill: QUALITY.collectors,
		item: "Robo Community Crate",
		team: "red",
	},
	/** Fewer particles: the Unusualifier. */
	particles: { fill: QUALITY.unusual, item: "Unusualifier", team: "grn" },
	/** The brand kit: the Titan sword, drawn in code. */
	brand: { fill: TITAN, item: "Titan sword", team: "titan" },
	/** Wallpapers and community shots: the Replay camera. */
	images: { fill: QUALITY.community, item: "Replay camera", team: "red" },
	/** Main menu backgrounds: the Decal Tool. */
	menu: { fill: QUALITY.valve, item: "Decal Tool", team: "ylw" },
	/**
	 * Sprays: a spray can. Not a Valve item: the site's own TF2-style Emote
	 * Spray art (public/art/items/emote-spray.webp), sized like the others.
	 */
	spray: { fill: QUALITY.genuine, item: "Emote Spray can", team: "grn" },
};

/** Live pack keys that share one of the bundled TF2 item pictures. */
const PACK_ALIASES: Record<string, string> = {
	"maps-ma": "mvm-hud",
	"maps-mvm": "mvm",
	"maps-titan": "maps",
	"mode-mvm": "mvm",
};

/** Known pack keys, for previews and tests. */
export const PACK_ICON_KEYS = Object.keys(ICONS);

const FALLBACK_TEAMS: PackTeam[] = ["ylw", "blu", "grn", "red"];
const FALLBACK_FILL: Record<string, string> = {
	blu: QUALITY.vintage,
	grn: QUALITY.genuine,
	red: QUALITY.collectors,
	ylw: QUALITY.unique,
};

function hashKey(key: string): number {
	let h = 0;
	// A missing key gets the first colour rather than breaking the page.
	for (const ch of key ?? "") {
		h = (h * 31 + ch.charCodeAt(0)) % 9973;
	}
	return h;
}

/** The team colour a pack wears: its own, or a steady pick for new packs. */
export function packTeam(key: string): PackTeam {
	const resolved = PACK_ALIASES[key] ?? key;
	return (
		ICONS[resolved]?.team ??
		(FALLBACK_TEAMS[hashKey(key) % FALLBACK_TEAMS.length] as PackTeam)
	);
}

/** Where the item pictures live in each app's public folder. */
const ART_BASE = "/packs";

function TitanSword() {
	return (
		<svg height={46} viewBox="130 -12 820 1088" width={35} x={14.5} y={9}>
			<g
				fill="#1c1a17"
				stroke="#1c1a17"
				strokeLinecap="round"
				strokeLinejoin="round"
				strokeWidth={5}
			>
				<path d="M532.2 1024.5 451.2 910.8 484 355.8l48.3-11.7z" />
				<path d="M484 355.8 368.7 331.4l21.5-64.8c.7-2 2.5-3.4 4.6-3.4l142-4.7z" />
				<path d="M542.2 1024.5V344.1l48.3 11.7 32.8 555z" />
				<path d="m590.5 355.7-53.7-97.2 142.9 4.7c2.1.1 3.9 1.4 4.6 3.4l21.5 64.8z" />
			</g>
			<g fill="none" stroke="#1c1a17" strokeLinejoin="round" strokeWidth={34}>
				<path d="M493.3 258.5v-144M581.3 258.5v-144" />
				<circle cx="536.8" cy="97.8" r="42.3" strokeWidth={52} />
				<path d="m613.3 912.6 129.3-23.7c1-.2 1.8-1.2 1.6-2.2l-51.4-420.4c-.1-1 .5-2 1.5-2.2l188-43.2c.9-.2 1.6-1 1.6-1.9V297.2c0-1.3-1.2-2.2-2.4-2l-175.7 36.1-115.3 24.4" />
				<path d="m456.7 910.8-119.3-21.9c-1-.2-1.8-1.2-1.6-2.2l51.4-420.4c.1-1-.5-2-1.5-2.2l-188-43.2c-.9-.2-1.6-1-1.6-1.9V297.2c0-1.3 1.2-2.2 2.4-2l175.7 36.1L484 355.8" />
			</g>
		</svg>
	);
}

export function PackIcon({
	className,
	label,
	name,
	pack,
}: {
	className?: string;
	/** Accessible name. Leave out when the pack name is already next to it. */
	label?: string;
	/** Pack name, used for the letter on new packs. */
	name?: string;
	/** Pack key, such as "core", "maps" or "mvm". */
	pack: string;
}) {
	const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
	const resolved = PACK_ALIASES[pack] ?? pack;
	const known = ICONS[resolved];
	const fill = known?.fill ?? FALLBACK_FILL[packTeam(pack)] ?? QUALITY.unique;
	const letter =
		(name ?? pack)
			.replace(/^titan\s+/i, "")
			.trim()
			.charAt(0)
			.toUpperCase() || "?";
	const art = known ? (resolved === "brand" ? null : resolved) : "core";
	return (
		<svg
			aria-hidden={label ? undefined : true}
			aria-label={label}
			className={cn("size-14 shrink-0 overflow-hidden rounded-xl", className)}
			data-slot="pack-icon"
			role={label ? "img" : undefined}
			viewBox="0 0 64 64"
		>
			<defs>
				{/* The backpack's lit middle and darker corners. */}
				<radialGradient cx="50%" cy="42%" id={`${id}-glow`} r="70%">
					<stop offset="0" stopColor="#fff" stopOpacity="0.38" />
					<stop offset="0.55" stopColor="#fff" stopOpacity="0" />
					<stop offset="1" stopColor="#000" stopOpacity="0.38" />
				</radialGradient>
				<filter
					height="140%"
					id={`${id}-shadow`}
					width="140%"
					x="-20%"
					y="-20%"
				>
					<feDropShadow
						dx="0"
						dy="1.6"
						floodColor="#000"
						floodOpacity="0.45"
						stdDeviation="1.4"
					/>
				</filter>
			</defs>
			<rect fill={fill} height="64" width="64" />
			<rect fill={`url(#${id}-glow)`} height="64" width="64" />
			{art ? (
				<image
					filter={`url(#${id}-shadow)`}
					height="54"
					href={`${ART_BASE}/${art}.webp`}
					width="54"
					x="5"
					y="5"
				/>
			) : (
				<TitanSword />
			)}
			{known ? null : (
				<>
					<circle cx={49} cy={49} fill="#1c1a17" r={11} />
					<text
						fill="#f4f1ea"
						fontFamily="var(--font-display, sans-serif)"
						fontSize={13}
						fontWeight={800}
						textAnchor="middle"
						x={49}
						y={53.6}
					>
						{letter}
					</text>
				</>
			)}
		</svg>
	);
}
