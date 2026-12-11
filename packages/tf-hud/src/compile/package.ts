// The download: a zip whose single top folder goes straight into tf/custom.

import { writeZip } from "../zip/zip";
import type { CompiledHud } from "./compile";

export function packHud(hud: CompiledHud): Uint8Array<ArrayBuffer> {
	const encoder = new TextEncoder();
	return writeZip(
		[...hud.files].map(([path, content]) => ({
			data: typeof content === "string" ? encoder.encode(content) : content,
			path: `${hud.folder}/${path}`,
		}))
	);
}
