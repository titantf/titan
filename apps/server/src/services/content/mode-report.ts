// What `build-content-manifest.ts` prints about a `mode:` pack.
import type { ModeBuild } from "./mode-build";

const section = (title: string, lines: readonly string[]) =>
	lines.length > 0
		? [`  ${title} (${lines.length}):`, ...lines.map((line) => `    ${line}`)]
		: [];

export function formatModeBuild(
	key: string,
	build: ModeBuild,
	assetSize: string
): string {
	const kept =
		build.keptAssets.length > 0
			? `, ${build.keptAssets.length} other published files kept`
			: "";
	return [
		`${key}: ${build.assets.length} assets (${assetSize}), ${build.maps.length} maps from the root, ${build.keptMaps.length} published maps kept${kept}; left out ${build.stock} stock files and ${build.excluded.length} in other packs`,
		...section("plugins or configs not found", build.missingSources),
		...section(
			"named but not in the content root",
			build.missing.map(({ from, path }) => `${path} <- ${from}`)
		),
		...section(
			"case differs from the file",
			build.caseMismatches.map(
				({ file, from, path }) => `${path} is ${file} <- ${from}`
			)
		),
		...section(
			"models that could not be read",
			build.unreadable.map(({ from, path }) => `${path}: ${from}`)
		),
		...section("left out (unsafe path)", build.unsafe),
		...section("left out (empty file)", build.empty),
	].join("\n");
}
