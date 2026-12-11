import { extname, resolve, sep } from "node:path";

/**
 * The file a request for `parts` under `root` may read, with its content
 * type, or null. Refuses anything that leaves `root` (`..`, absolute parts)
 * and any file type not in `types`.
 */
export function resolveAssetPath(
	root: string,
	parts: readonly string[],
	types: Readonly<Record<string, string>>
): { file: string; type: string } | null {
	const base = resolve(root);
	const file = resolve(base, ...parts);
	const type = types[extname(file).toLowerCase()];
	if (!(type && file.startsWith(`${base}${sep}`))) {
		return null;
	}
	return { file, type };
}
