import type { CSSProperties, ReactNode } from "react";
import { TitanMark } from "@/components/site/logo";

export const KIT = "/brand/kit";
export const ZIP = `${KIT}/titan-brand-kit.zip`;
export const ZIP_SIZE = "620 KB";

export const INK = "#111921";
export const TITAN = "#4BDEFF";

/** Brand colours. Hex values match the oklch tokens in @hype/ui globals.css. */
export const COLOURS = {
	black: { hex: "#000000", ink: "#FFFFFF", name: "Black", oklch: "0 0 0" },
	green: {
		hex: "#729E42",
		ink: INK,
		name: "Green",
		oklch: "0.647 0.131 130.7",
	},
	ink: { hex: INK, ink: "#FFFFFF", name: "Ink", oklch: "0.21 0.02 245" },
	paper: { hex: "#FFFFFF", ink: INK, name: "White", oklch: "1 0 0" },
	red: {
		hex: "#B8383B",
		ink: "#FFFFFF",
		name: "RED",
		oklch: "0.531 0.164 23.5",
	},
	titan: {
		hex: TITAN,
		ink: INK,
		name: "Titan blue",
		oklch: "0.837 0.129 216.1",
	},
	yellow: {
		hex: "#E7B53C",
		ink: INK,
		name: "Yellow",
		oklch: "0.798 0.144 85.4",
	},
} as const;
export type ColourKey = keyof typeof COLOURS;

export function rgb(hex: string) {
	return [1, 3, 5]
		.map((i) => Number.parseInt(hex.slice(i, i + 2), 16))
		.join(", ");
}

/* ---------------------------------- logos --------------------------------- */

export interface Asset {
	bg: string;
	fg?: string;
	files: [label: string, href: string][];
	name: string;
	note: string;
	preview: ReactNode;
	wide?: boolean;
}

export const both = (path: string): [string, string][] => [
	["SVG", `${KIT}/${path}.svg`],
	["PNG", `${KIT}/${path}.png`],
];

export const MARKS: Asset[] = [
	{
		bg: "#000000",
		files: both("logo/titan-mark-white"),
		fg: "#FFFFFF",
		name: "White",
		note: "On black, dark photos and video.",
		preview: <TitanMark className="h-full max-h-36" />,
	},
	{
		bg: TITAN,
		files: both("logo/titan-mark-ink"),
		fg: INK,
		name: "Ink",
		note: "On Titan blue and light fills.",
		preview: <TitanMark className="h-full max-h-36" />,
	},
	{
		bg: INK,
		files: both("logo/titan-mark-blue"),
		fg: TITAN,
		name: "Titan blue",
		note: "On ink or black only.",
		preview: <TitanMark className="h-full max-h-36" />,
	},
	{
		bg: "#F2F4F7",
		files: both("logo/titan-mark-black"),
		fg: "#000000",
		name: "Black",
		note: "For print and one-colour jobs.",
		preview: <TitanMark className="h-full max-h-36" />,
	},
];

export const img = (
	src: string,
	className: string,
	[width, height]: [number, number] = [1024, 1024]
) => (
	// biome-ignore lint/performance/noImgElement: static SVG and PNG kit files, shown as they download
	<img
		alt=""
		className={className}
		decoding="async"
		height={height}
		loading="lazy"
		src={src}
		width={width}
	/>
);

export const ICONS: Asset[] = [
	{
		bg: "var(--tint)",
		files: both("icon/titan-icon-blue"),
		name: "App icon, blue",
		note: "Discord servers, apps, avatars.",
		preview: img(`${KIT}/icon/titan-icon-blue.svg`, "size-32"),
	},
	{
		bg: "var(--tint)",
		files: both("icon/titan-icon-black"),
		name: "App icon, black",
		note: "When blue would clash.",
		preview: img(`${KIT}/icon/titan-icon-black.svg`, "size-32"),
	},
	{
		bg: "var(--tint)",
		files: both("icon/titan-badge-blue"),
		name: "Badge, blue",
		note: "Round crops: Steam, YouTube, Twitch.",
		preview: img(`${KIT}/icon/titan-badge-blue.svg`, "size-32"),
	},
	{
		bg: "var(--tint)",
		files: both("icon/titan-badge-black"),
		name: "Badge, black",
		note: "Round crops on light pages.",
		preview: img(`${KIT}/icon/titan-badge-black.svg`, "size-32"),
	},
];

export const LOCKUPS: Asset[] = [
	{
		bg: "#000000",
		files: [["PNG", `${KIT}/lockup/titan-lockup-white.png`]],
		name: "Lockup, white",
		note: "The sword with the titan.tf wordmark, for dark backgrounds.",
		preview: img(
			`${KIT}/lockup/titan-lockup-white.png`,
			"h-auto w-full max-w-sm",
			[1453, 514]
		),
		wide: true,
	},
	{
		bg: "#F2F4F7",
		files: [["PNG", `${KIT}/lockup/titan-lockup-ink.png`]],
		name: "Lockup, ink",
		note: "The sword with the titan.tf wordmark, for light backgrounds.",
		preview: img(
			`${KIT}/lockup/titan-lockup-ink.png`,
			"h-auto w-full max-w-sm",
			[1453, 514]
		),
		wide: true,
	},
];

export const MASK: CSSProperties = {
	height: "7.5rem",
	maskImage: `url(${KIT}/logo/titan-mark-white.svg)`,
	maskPosition: "center",
	maskRepeat: "no-repeat",
	maskSize: "contain",
	width: "6rem",
};

/* -------------------------------- wallpapers ------------------------------- */

export const WALLS: {
	bg: string;
	fg: string;
	href: string;
	name: string;
	phone: boolean;
}[] = [
	{
		bg: "#000000",
		fg: "#FFFFFF",
		href: `${KIT}/wallpaper/titan-wallpaper-desktop-black.png`,
		name: "Desktop, black",
		phone: false,
	},
	{
		bg: TITAN,
		fg: INK,
		href: `${KIT}/wallpaper/titan-wallpaper-desktop-blue.png`,
		name: "Desktop, blue",
		phone: false,
	},
	{
		bg: "#000000",
		fg: "#FFFFFF",
		href: `${KIT}/wallpaper/titan-wallpaper-phone-black.png`,
		name: "Phone, black",
		phone: true,
	},
	{
		bg: TITAN,
		fg: INK,
		href: `${KIT}/wallpaper/titan-wallpaper-phone-blue.png`,
		name: "Phone, blue",
		phone: true,
	},
];
