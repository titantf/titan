// The filled icons the board draws TF2's emblems and buttons with: weapons
// in the kill feed, the main menu's buttons, the buildings, MvM's robots.
// One path each on a 24 unit box, drawn in the current colour.

const ICONS = {
	bell: "M12 2a2 2 0 0 1 2 2v1a6 6 0 0 1 4 6v5l2 2v1H4v-1l2-2v-5a6 6 0 0 1 4-6V4a2 2 0 0 1 2-2zm-2 19h4a2 2 0 0 1-4 0z",
	book: "M4 3h7v18H4zM13 3h7v18h-7z",
	bug: "M8 6a4 4 0 0 1 8 0zM6 8h12v8a6 6 0 0 1-12 0zM2 11h4v2H2zm16 0h4v2h-4zM3 17l3-2 1 2-3 2zm18 0-3-2-1 2 3 2z",
	chat: "M3 4h18v12h-9l-5 4v-4H3z",
	coach: "M12 2a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM4 21a8 8 0 0 1 16 0z",
	contract: "M5 2h11l3 3v17H5zm3 6h8v2H8zm0 4h8v2H8zm0 4h5v2H8z",
	film: "M3 5h18v14H3zm2 2v2h2V7zm12 0v2h2V7zM5 15v2h2v-2zm12 0v2h2v-2z",
	gear: "M10 2h4l1 3 3-1 2 3-2 2 1 3-3 1v3h-4l-1-3-3 1-2-3 2-2-1-3 3-1zm2 7a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
	gun: "M2 9h16l2-2h2v6h-8l-2 2v4H8v-4l-2-2H2z",
	medal: "M8 2h8l-2 6h-4zM12 9a6 6 0 1 1 0 12 6 6 0 0 1 0-12z",
	mic: "M9 2h6v11H9zM5 10h2a5 5 0 0 0 10 0h2a7 7 0 0 1-6 7v3h-2v-3a7 7 0 0 1-6-7z",
	news: "M3 4h15v16H5a2 2 0 0 1-2-2zm15 4h3v10a2 2 0 0 1-3 0zM6 7h9v3H6zm0 5h9v2H6zm0 4h9v2H6z",
	power:
		"M11 2h2v10h-2zM6.3 5.3l1.4 1.4a7 7 0 1 0 8.6 0l1.4-1.4a9 9 0 1 1-11.4 0z",
	robot: "M9 2h6v3h3v4h2v6h-2v6H6v-6H4V9h2V5h3zm0 8v3h2v-3zm4 0v3h2v-3z",
	skull:
		"M12 2a9 9 0 0 1 9 9v4l-3 2v4H6v-4l-3-2v-4a9 9 0 0 1 9-9zm-4 9a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm8 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4z",
	speaker: "M3 9h4l5-5v16l-5-5H3zm12-1a5 5 0 0 1 0 8l-1-2a3 3 0 0 0 0-4z",
	star: "M12 2l3 7h7l-5.5 4.5L18.5 21 12 16.5 5.5 21l2-7.5L2 9h7z",
	trophy:
		"M6 2h12v3h3v3a5 5 0 0 1-5 5 5 5 0 0 1-3 2v3h3v3H8v-3h3v-3a5 5 0 0 1-3-2 5 5 0 0 1-5-5V5h3zm0 5H5v1a3 3 0 0 0 1 2zm12 0v3a3 3 0 0 0 1-2V7z",
	tv: "M3 5h18v12H3zm6 14h6v2H9z",
	vote: "M4 11h16v10H4zm3-9h10l-2 7H9z",
	wrench:
		"M14 2a6 6 0 0 0-5.7 7.9L2 16.2 5.8 20l6.3-6.3A6 6 0 0 0 20 8l-3 3-3-1-1-3 3-3a6 6 0 0 0-2-2z",
	x: "M5.6 3 12 9.4 18.4 3 21 5.6 14.6 12 21 18.4 18.4 21 12 14.6 5.6 21 3 18.4 9.4 12 3 5.6z",
} as const;

export type IconName = keyof typeof ICONS;

/** A filled icon in TF2's emblem style, in the current colour. */
export function Icon({ name }: { name: IconName }) {
	return (
		<svg aria-hidden="true" className="hb-icon" viewBox="0 0 24 24">
			<path d={ICONS[name]} />
		</svg>
	);
}
