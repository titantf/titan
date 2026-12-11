import { readFile, stat } from "node:fs/promises";

import { ENV } from "@/env";
import { resolveAssetPath } from "@/lib/asset-path";

/**
 * Serves the converted TF2 models at /assets/tf2/* from TF2_ASSETS_DIR (the
 * output folder of the asset tool) during development. Valve's files and the
 * converted files are never in the repo. Production sets ASSET_ORIGIN, and
 * next.config rewrites /assets/* there before this handler is reached.
 */
const TYPES: Record<string, string> = {
	".glb": "model/gltf-binary",
	".json": "application/json",
	".png": "image/png",
	".webp": "image/webp",
};

const notFound = () => new Response("Not found", { status: 404 });

export async function GET(
	_request: Request,
	{ params }: { params: Promise<{ path: string[] }> }
) {
	const root = ENV.TF2_ASSETS_DIR;
	if (!root) {
		return notFound();
	}
	const { path } = await params;
	const found = resolveAssetPath(root, path, TYPES);
	if (!found) {
		return notFound();
	}
	try {
		const info = await stat(found.file);
		if (!info.isFile()) {
			return notFound();
		}
		return new Response(new Uint8Array(await readFile(found.file)), {
			headers: {
				"Cache-Control": "public, max-age=86400",
				"Content-Security-Policy": "default-src 'none'; sandbox",
				"Content-Type": found.type,
				"X-Content-Type-Options": "nosniff",
			},
		});
	} catch {
		return notFound();
	}
}
