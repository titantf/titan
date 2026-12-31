import { cn } from "@hype/ui/lib/utils";
import { Fragment } from "react";

import type { Download } from "./types";

/**
 * Sprays. They ship with the web app in `public/downloads/sprays`, so they
 * deploy with every build. The Titan QR spray was redrawn in Dec 2026 (ink
 * code on a Titan blue tile, the sword in the middle); the VTF keeps the
 * legacy file's format: 512 px, DXT1 with 1-bit alpha, no mipmaps.
 */
export const SPRAY_DIR = "/downloads/sprays";

/** The folder TF2 reads sprays from, inside the game's `tf` folder. */
export const SPRAY_FOLDER = "materials/vgui/logos";

const IN_PARTS = /[\s/\\]/;
const FOLDERS = /[^/\\]*[/\\]|[^/\\]+/g;

/** A path may wrap between its folders; one name (`titan-qr`) stays whole. */
function Path({ children }: { children: string }) {
	return (
		<code
			className={cn(
				"rounded bg-tint px-1 py-0.5 font-mono text-[0.85em]",
				IN_PARTS.test(children) ? "break-words" : "whitespace-nowrap"
			)}
		>
			{(children.match(FOLDERS) ?? []).map((part, at) => (
				<Fragment key={part}>
					{at > 0 ? <wbr /> : null}
					{part}
				</Fragment>
			))}
		</code>
	);
}

export const SPRAYS: Download[] = [
	{
		description:
			"A QR code on a Titan blue tile, with the Titan sword in the middle. Scanning it opens titan.tf. A spray is two files: the VMT (the material) and the VTF (the picture).",
		icon: "spray",
		install: [
			<>
				Download both files and keep their names: the VMT finds the VTF by its
				name, <Path>titan-qr</Path>.
			</>,
			<>
				Open your <Path>tf</Path> folder: in Steam, right-click Team Fortress 2,
				choose Manage, then Browse local files, and open <Path>tf</Path>. On
				Windows it is usually{" "}
				<Path>
					C:\Program Files (x86)\Steam\steamapps\common\Team Fortress 2\tf
				</Path>
				.
			</>,
			<>
				Put both files in <Path>{SPRAY_FOLDER}</Path> inside <Path>tf</Path>.
				Make the <Path>materials</Path>, <Path>vgui</Path> and{" "}
				<Path>logos</Path> folders if they are not there.
			</>,
			<>
				Restart TF2 if it was running, open Options, then Multiplayer, and pick{" "}
				<Path>titan-qr</Path> as your spray. Spray it in game with your spray
				key (T by default).
			</>,
		],
		links: [
			["Download VMT", `${SPRAY_DIR}/titan-qr.vmt`, "titan-qr.vmt"],
			["Download VTF", `${SPRAY_DIR}/titan-qr.vtf`, "titan-qr.vtf"],
		],
		art: [
			{
				alt: "The Titan QR spray: a dark QR code on a Titan blue tile, the Titan sword in the middle and TITAN.TF underneath",
				contain: true,
				height: 1024,
				src: `${SPRAY_DIR}/titan-qr.png`,
				width: 1024,
			},
		],
		artLayout: "side",
		name: "Titan QR Spray",
	},
];
