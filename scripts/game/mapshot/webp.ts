/**
 * WebP encoding with sharp (libvips). The repo already ships sharp as the
 * image optimiser of Next.js (apps/web), so the rig loads that copy instead
 * of adding a dependency of its own: from `MAPSHOT_SHARP` (a sharp package
 * folder) when set, else as a plain `sharp` import, else through the `next`
 * package apps/web resolves.
 */
import { existsSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

import { ROOT } from "../live/config";
import type { Rgba } from "./image";

/** The few calls of sharp the rig makes. */
interface SharpChain {
	toBuffer: () => Promise<Buffer>;
	webp: (options: {
		alphaQuality?: number;
		effort?: number;
		quality: number;
	}) => SharpChain;
}
type SharpFactory = (
	input: Uint8Array,
	options: { raw: { channels: 4; height: number; width: number } }
) => SharpChain;

/** Quality of the spectator shots and of the overview (lossy WebP, 0 to 100). */
export const WEBP_QUALITY = 88;

let cached: SharpFactory | null = null;

function fromPackage(packageJson: string): SharpFactory | null {
	try {
		return createRequire(packageJson)("sharp") as SharpFactory;
	} catch {
		return null;
	}
}

/** Bun's isolated store keeps next under node_modules/.bun/next@<version>+<hash>/. */
function nextPackages(): string[] {
	const out: string[] = [];
	const direct = join(ROOT, "apps/web/node_modules/next/package.json");
	if (existsSync(direct)) {
		out.push(direct);
	}
	const store = join(ROOT, "node_modules/.bun");
	if (existsSync(store)) {
		for (const dir of readdirSync(store)
			.filter((d) => d.startsWith("next@"))
			.sort()
			.reverse()) {
			const pkg = join(store, dir, "node_modules/next/package.json");
			if (existsSync(pkg)) {
				out.push(pkg);
			}
		}
	}
	return out;
}

export async function loadSharp(): Promise<SharpFactory> {
	if (cached) {
		return cached;
	}
	const fromEnv = process.env.MAPSHOT_SHARP;
	if (fromEnv) {
		const found = fromPackage(join(fromEnv, "package.json"));
		if (!found) {
			throw new Error(`MAPSHOT_SHARP=${fromEnv} is not a sharp package folder`);
		}
		cached = found;
		return found;
	}
	try {
		// A variable specifier: sharp is not a declared dependency, so the type
		// check must not resolve it.
		const name = "sharp";
		const mod = (await import(name)) as { default: SharpFactory };
		cached = mod.default;
		return cached;
	} catch {
		// Not a direct dependency of the repo: use Next's copy.
	}
	for (const pkg of nextPackages()) {
		const found = fromPackage(pkg);
		if (found) {
			cached = found;
			return found;
		}
	}
	throw new Error(
		"sharp not found: run `bun install` (Next.js brings it) or set MAPSHOT_SHARP to a sharp package folder"
	);
}

/** Lossy WebP of an RGBA image (alpha kept). */
export async function encodeWebp(
	image: Rgba,
	quality = WEBP_QUALITY
): Promise<Uint8Array> {
	const sharp = await loadSharp();
	const out = await sharp(image.data, {
		raw: { channels: 4, height: image.height, width: image.width },
	})
		.webp({ alphaQuality: 100, effort: 5, quality })
		.toBuffer();
	return new Uint8Array(out);
}
