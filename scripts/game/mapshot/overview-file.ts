/**
 * A map's own overview (SPEC section 3: "if the map ships
 * resource/overviews/<map>.txt and its material, use that instead"). Looked
 * up in the files packed into the BSP first, then loose in the given game
 * folders (tf/ and each tf/custom/<addon>/).
 *
 * The file's `scale` is world units per pixel of a 1024 px picture (Source
 * draws overviews in a 1024 unit square whatever the texture size), so the
 * manifest's scale is `scale * 1024 / width`. `pos_x` and `pos_y` are the
 * world position of the picture's top-left corner, as in the rig's own.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { KeyValues } from "../keyvalues";
import { kvString, parseKeyValues } from "../keyvalues";
import type { Rgba } from "./image";
import { decodeVtf } from "./vtf";

const ENGINE_OVERVIEW_SIZE = 1024;
const VMT_EXT = /\.vmt$/iu;

/** Reads a game file by its lowercase forward-slash path; null when absent. */
export type GameFiles = (path: string) => Uint8Array | null;

export interface MapOverviewFile {
	image: Rgba;
	posX: number;
	posY: number;
	rotate: boolean;
	/** World units per picture pixel. */
	scale: number;
	/** Where it was found, for the log. */
	source: string;
}

/** Game files from a packed BSP's zip (bsp.ts `bspPakfile`) and loose game folders, in that order. */
export function gameFiles(
	pak: Map<string, () => Uint8Array>,
	roots: string[]
): GameFiles {
	const folders: string[] = [];
	for (const root of roots) {
		folders.push(root);
		const custom = join(root, "custom");
		if (existsSync(custom)) {
			for (const addon of readdirSync(custom).sort()) {
				folders.push(join(custom, addon));
			}
		}
	}
	return (path) => {
		const key = path.toLowerCase().replaceAll("\\", "/");
		const packed = pak.get(key);
		if (packed) {
			return packed();
		}
		for (const folder of folders) {
			const file = join(folder, key);
			if (existsSync(file)) {
				return new Uint8Array(readFileSync(file));
			}
		}
		return null;
	};
}

/** A key of a KeyValues block, any case. */
function keyAnyCase(block: KeyValues, key: string): string | undefined {
	const found = Object.keys(block).find(
		(k) => k.toLowerCase() === key.toLowerCase()
	);
	return found === undefined ? undefined : kvString(block, found);
}

/** The first block of a KeyValues file (overview files and VMTs are one block). */
function firstBlock(text: string): KeyValues {
	const root = parseKeyValues(text);
	const [value] = Object.values(root);
	return typeof value === "object" ? value : {};
}

/** The texture of a material: its VMT's $basetexture, else a VTF of the same name. */
function materialTexture(
	files: GameFiles,
	material: string
): Uint8Array | null {
	const name = material
		.toLowerCase()
		.replaceAll("\\", "/")
		.replace(VMT_EXT, "");
	const vmt = files(`materials/${name}.vmt`);
	if (vmt) {
		const base = keyAnyCase(
			firstBlock(new TextDecoder().decode(vmt)),
			"$basetexture"
		);
		if (base) {
			const vtf = files(
				`materials/${base.toLowerCase().replaceAll("\\", "/")}.vtf`
			);
			if (vtf) {
				return vtf;
			}
		}
	}
	return files(`materials/${name}.vtf`);
}

/** The map's own overview, or null when it ships none (or it cannot be read). */
export function findMapOverview(
	map: string,
	files: GameFiles
): MapOverviewFile | null {
	const path = `resource/overviews/${map.toLowerCase()}.txt`;
	const text = files(path);
	if (!text) {
		return null;
	}
	const block = firstBlock(new TextDecoder().decode(text));
	const material = keyAnyCase(block, "material");
	const posX = Number(keyAnyCase(block, "pos_x"));
	const posY = Number(keyAnyCase(block, "pos_y"));
	const scale = Number(keyAnyCase(block, "scale"));
	if (
		!(material && Number.isFinite(posX) && Number.isFinite(posY) && scale > 0)
	) {
		return null;
	}
	const vtf = materialTexture(files, material);
	if (!vtf) {
		return null;
	}
	const image = decodeVtf(vtf);
	return {
		image,
		posX,
		posY,
		rotate: keyAnyCase(block, "rotate") === "1",
		scale: (scale * ENGINE_OVERVIEW_SIZE) / image.width,
		source: path,
	};
}
