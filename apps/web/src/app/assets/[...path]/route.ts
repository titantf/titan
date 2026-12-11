import { readFile, stat } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";

import { ENV } from "@/env";

/**
 * Serves legacy item art and images at /assets/* from ASSETS_DIR (a local
 * copy of the legacy site's assets/ folder) during development. Production
 * sets ASSET_ORIGIN instead, and next.config rewrites /assets/* there before
 * this handler is reached.
 */
const TYPES: Record<string, string> = {
	".gif": "image/gif",
	".jpeg": "image/jpeg",
	".jpg": "image/jpeg",
	".png": "image/png",
	".svg": "image/svg+xml",
	".webm": "video/webm",
	".webp": "image/webp",
};

/** TF2 class and item models and the per-class item lists, only under /assets/tf. */
const TF_TYPES: Record<string, string> = {
	".glb": "model/gltf-binary",
	".json": "application/json",
};

const typeOf = (path: string[], file: string) => {
	const ext = extname(file).toLowerCase();
	return TYPES[ext] ?? (path[0] === "tf" ? TF_TYPES[ext] : undefined);
};

const notFound = () => new Response("Not found", { status: 404 });

export async function GET(
	_request: Request,
	{ params }: { params: Promise<{ path: string[] }> }
) {
	const root = ENV.ASSETS_DIR;
	if (!root) {
		return notFound();
	}
	const { path } = await params;
	const base = resolve(root);
	const file = resolve(base, ...path);
	const type = typeOf(path, file);
	if (!(type && file.startsWith(`${base}${sep}`))) {
		return notFound();
	}
	try {
		const info = await stat(file);
		if (!info.isFile()) {
			return notFound();
		}
		return new Response(new Uint8Array(await readFile(file)), {
			headers: {
				"Cache-Control": "public, max-age=86400",
				"Content-Security-Policy": "default-src 'none'; sandbox",
				"Content-Type": type,
			},
		});
	} catch {
		return notFound();
	}
}
