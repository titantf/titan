import type { FlairItem, FlairLoadout } from "@hype/contracts/flair-catalog";

import { PlayerAvatar } from "@/components/flair/player-avatar";
import { useMe } from "@/hooks/use-me";

import rack from "./loadout-rack.module.css";
import styles from "./loadout-scene.module.css";

/** Stand-in wearer for signed-out visitors. */
export const DEMO_ID = "rotl-demo";

/**
 * The wearer of every piece in the scene. A signed-in visitor wears it as
 * themselves, so "Show other players' flair" off never hides the try-on
 * (viewer-style.tsx hides only other players' flair).
 */
export function useWearerId(): string {
	const me = useMe();
	return me.data?.user.steamId ?? DEMO_ID;
}

/** A see-through class figure (public/avatars/class), so backdrops show. */
export function MercSvg({ merc }: { merc: string }) {
	return (
		<svg aria-hidden="true" className={styles.figureSvg} focusable="false">
			<use href={`/avatars/class/${merc}.svg#s`} />
		</svg>
	);
}

/** What an item is tried on in the rack: a head, a disc or a small figure. */
function Wearer({ item }: { item: FlairItem }) {
	const wearer = useWearerId();
	const flair: FlairLoadout = { [item.kind]: item.id };
	if (item.kind === "backdrop") {
		return (
			<span className={rack.chipBase}>
				<PlayerAvatar context="profile" flair={flair} steamId={wearer}>
					<span className={rack.chipFigure}>
						<MercSvg merc="soldier" />
					</span>
				</PlayerAvatar>
			</span>
		);
	}
	return (
		<PlayerAvatar context="profile" flair={flair} steamId={wearer}>
			<span className={item.kind === "hat" ? rack.head : rack.disc} />
		</PlayerAvatar>
	);
}

/**
 * One item on the rack: a real button, named after the item, pressed while
 * the big figure wears it. Its art moves only while hovered or focused
 * (loadout-scene.module.css), so the rack is calm until you reach for it.
 */
export function RackItem({
	item,
	onWear,
	worn,
}: {
	item: FlairItem;
	onWear: (item: FlairItem) => void;
	worn: boolean;
}) {
	return (
		<button
			aria-label={item.name}
			aria-pressed={worn}
			className={rack.item}
			data-shape={item.kind === "hat" ? "hat" : "chip"}
			onClick={() => onWear(item)}
			title={item.name}
			type="button"
		>
			<span aria-hidden="true" className={rack.lift}>
				<Wearer item={item} />
			</span>
		</button>
	);
}

/* --------------------------------- art ----------------------------------- */

const BULBS = [
	{ d: 0, x: 34, y: 12 },
	{ d: 1.1, x: 67, y: 12 },
	{ d: 2.3, x: 100, y: 12 },
	{ d: 0.6, x: 133, y: 12 },
	{ d: 1.7, x: 166, y: 12 },
	{ d: 2.9, x: 12, y: 54 },
	{ d: 0.9, x: 12, y: 102 },
	{ d: 2.1, x: 12, y: 150 },
	{ d: 1.4, x: 12, y: 198 },
	{ d: 0.3, x: 188, y: 54 },
	{ d: 2.6, x: 188, y: 102 },
	{ d: 1.2, x: 188, y: 150 },
	{ d: 3.2, x: 188, y: 198 },
] as const;

/** The dressing-room mirror with its ring of bulbs, behind the figure. */
export function MirrorArt({ className }: { className?: string }) {
	return (
		<svg
			aria-hidden="true"
			className={className}
			focusable="false"
			overflow="visible"
			preserveAspectRatio="xMidYMax meet"
			viewBox="0 0 200 240"
		>
			<defs>
				<linearGradient id="rotl-loadout-glass" x1="0" x2="0" y1="0" y2="1">
					<stop offset="0" stopColor="#2a2250" />
					<stop offset="1" stopColor="#120e26" />
				</linearGradient>
			</defs>
			<rect fill="#2b2146" height="240" rx="22" width="200" />
			<rect
				fill="#e9c47a"
				height="196"
				opacity="0.6"
				rx="10"
				width="156"
				x="22"
				y="22"
			/>
			<rect
				fill="url(#rotl-loadout-glass)"
				height="188"
				rx="8"
				width="148"
				x="26"
				y="26"
			/>
			<path d="M118 26H140L72 214H50Z" fill="#f6ead0" opacity="0.07" />
			<path d="M150 26H158L90 214H82Z" fill="#f6ead0" opacity="0.05" />
			{BULBS.map((b) => (
				<g
					className={styles.bulb}
					key={`${b.x}-${b.y}`}
					style={{ animationDelay: `${b.d}s` }}
				>
					<circle cx={b.x} cy={b.y} fill="#ef8a4e" opacity="0.3" r="10" />
					<circle cx={b.x} cy={b.y} fill="#f6ead0" r="6" />
					<circle cx={b.x - 2} cy={b.y - 2} fill="#ffffff" r="2" />
				</g>
			))}
		</svg>
	);
}

/** A round RED pedestal with a gold top, for the figure to stand on. */
export function PedestalArt({ className }: { className?: string }) {
	return (
		<svg
			aria-hidden="true"
			className={className}
			focusable="false"
			viewBox="0 0 160 44"
		>
			<ellipse cx="80" cy="38" fill="#0b0a1a" opacity="0.55" rx="78" ry="6" />
			<path d="M10 10V30A70 9 0 0 0 150 30V10Z" fill="#b8413e" />
			<path d="M10 22A70 9 0 0 0 150 22V26A70 9 0 0 1 10 26Z" fill="#8f302e" />
			<ellipse cx="80" cy="10" fill="#e9c47a" rx="70" ry="9" />
			<ellipse cx="80" cy="10" fill="#f6ead0" opacity="0.35" rx="50" ry="5" />
		</svg>
	);
}

const STRIPES = Array.from({ length: 13 }, (_, i) => i * 80);
const PANELS = Array.from({ length: 6 }, (_, i) => 30 + i * 160);
const BOARDS = [730, 772, 822, 880, 946] as const;
const SCALLOPS = Array.from({ length: 10 }, (_, i) => i * 100);

/** The drape across the top, ending in scallops. */
const VALANCE = `M0 0H1000V220${SCALLOPS.toReversed()
	.map((x) => `Q${x + 50} 285 ${x} 220`)
	.join("")}Z`;

/** A coat on a hanger, hanging from the rail at (0, 0). */
function Coat({ x, fill, shade }: { x: number; fill: string; shade: string }) {
	return (
		<g transform={`translate(${x} 300)`}>
			<path
				d="M0 4V14M-26 30L0 14L26 30"
				fill="none"
				stroke="#e9c47a"
				strokeLinecap="round"
				strokeWidth="4"
			/>
			<path
				d="M-28 30H28L46 70L40 210H-40L-46 70Z"
				fill={fill}
				transform="translate(0 2)"
			/>
			<path d="M-10 32L0 60L10 32Z" fill={shade} />
			<path d="M-2 60H2V210H-2Z" fill={shade} />
		</g>
	);
}

/**
 * The room: a backstage dressing room at night. RED velvet at the top and
 * left, a BLU curtain on the right, striped wallpaper, a rail of coats and a
 * warm pool of light on the boards. Drawn on a square, cut to fit: the
 * middle of it shows at every shape of the stage.
 */
export function RoomArt({ className }: { className?: string }) {
	return (
		<svg
			aria-hidden="true"
			className={className}
			focusable="false"
			preserveAspectRatio="xMidYMid slice"
			viewBox="0 0 1000 1000"
		>
			<defs>
				<radialGradient cx="0.5" cy="0.5" id="rotl-loadout-pool" r="0.5">
					<stop offset="0" stopColor="#ef8a4e" stopOpacity="0.3" />
					<stop offset="1" stopColor="#ef8a4e" stopOpacity="0" />
				</radialGradient>
			</defs>
			<rect fill="#0b0a1a" height="1000" width="1000" />
			<rect fill="#1a1430" height="690" width="1000" />
			{STRIPES.map((x) => (
				<rect fill="#201939" height="560" key={x} width="24" x={x + 28} />
			))}
			<rect fill="#e9c47a" height="10" opacity="0.35" width="1000" y="560" />
			<rect fill="#150f28" height="120" width="1000" y="570" />
			{PANELS.map((x) => (
				<rect
					fill="#1a1430"
					height="80"
					key={x}
					rx="6"
					width="130"
					x={x}
					y="590"
				/>
			))}
			<rect fill="#110c22" height="310" width="1000" y="690" />
			{BOARDS.map((y) => (
				<rect fill="#0b0a1a" height="4" key={y} width="1000" y={y} />
			))}
			<ellipse
				cx="300"
				cy="640"
				fill="url(#rotl-loadout-pool)"
				rx="520"
				ry="360"
			/>

			<rect
				fill="#e9c47a"
				height="8"
				opacity="0.7"
				width="250"
				x="610"
				y="300"
			/>
			<rect
				fill="#e9c47a"
				height="420"
				opacity="0.5"
				width="8"
				x="610"
				y="300"
			/>
			<rect
				fill="#e9c47a"
				height="420"
				opacity="0.5"
				width="8"
				x="852"
				y="300"
			/>
			<Coat fill="#b8413e" shade="#8f302e" x={680} />
			<Coat fill="#5b87a6" shade="#46708f" x={790} />

			<rect
				fill="#f6ead0"
				height="96"
				opacity="0.85"
				transform="rotate(-4 460 380)"
				width="76"
				x="422"
				y="332"
			/>
			<rect
				fill="#1a1430"
				height="40"
				opacity="0.5"
				transform="rotate(-4 460 380)"
				width="56"
				x="432"
				y="344"
			/>
			<circle cx="458" cy="334" fill="#ef8a4e" r="5" />

			<path
				d="M0 0H200C185 180 160 400 120 520C150 600 185 800 210 1000H0Z"
				fill="#b8413e"
			/>
			<path
				d="M60 0C70 200 60 380 70 520C80 640 90 820 110 1000H70C55 820 45 640 40 520C35 380 40 200 30 0Z"
				fill="#8f302e"
			/>
			<path
				d="M1000 0H800C815 180 840 400 880 520C850 600 815 800 790 1000H1000Z"
				fill="#5b87a6"
			/>
			<path
				d="M940 0C930 200 940 380 930 520C920 640 910 820 890 1000H930C945 820 955 640 960 520C965 380 960 200 970 0Z"
				fill="#46708f"
			/>
			<ellipse cx="122" cy="520" fill="#e9c47a" rx="26" ry="12" />
			<ellipse cx="878" cy="520" fill="#e9c47a" rx="26" ry="12" />

			<rect fill="#0b0a1a" height="40" opacity="0.4" width="1000" />
			<path d={VALANCE} fill="#b8413e" />
			{SCALLOPS.map((x) => (
				<rect
					fill="#8f302e"
					height="245"
					key={x}
					opacity="0.6"
					width="10"
					x={x + 45}
				/>
			))}
			{SCALLOPS.slice(1).map((x) => (
				<circle cx={x} cy="226" fill="#e9c47a" key={x} r="7" />
			))}
		</svg>
	);
}
