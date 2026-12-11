import type { Download } from "./types";

/**
 * Sprays, ported from the legacy downloads page. The files are byte-for-byte
 * copies of the legacy `assets/downloads/sprays` and ship with the web app
 * in `public/downloads/sprays`, so they deploy with every build.
 */
export const SPRAY_DIR = "/downloads/sprays";

/** The folder TF2 reads sprays from, inside the game's `tf` folder. */
export const SPRAY_FOLDER = "materials/vgui/logos";

function Path({ children }: { children: string }) {
	return (
		<code className="break-all rounded bg-tint px-1 py-0.5 font-mono text-[0.85em]">
			{children}
		</code>
	);
}

export const SPRAYS: Download[] = [
	{
		description:
			"A QR code in Titan blue that opens titan.tf when someone scans it. A spray is two files: the VMT (the material) and the VTF (the picture).",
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
		name: "Titan QR Spray",
		preview: {
			alt: "The Titan QR spray: a blue to purple QR code that opens titan.tf",
			height: 1160,
			src: `${SPRAY_DIR}/titan-qr.png`,
			width: 1160,
		},
	},
];
