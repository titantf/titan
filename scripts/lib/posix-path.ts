// Repo paths with forward slashes on every OS. node:path writes backslashes
// on Windows, while the allow lists, map keys, printed paths and generated
// docs of scripts/ use forward slashes, as git does. Produce a relative path
// through these helpers wherever it is compared, printed or written. Where
// `sep` is already "/" (Linux, macOS) every helper returns what node:path
// returns.
import { isAbsolute, relative, sep } from "node:path";

const PARENT = `..${sep}`;

/** `path` with forward slashes. */
export const toPosix = (path: string): string =>
	sep === "/" ? path : path.replaceAll(sep, "/");

/** `to` relative to `from`, with forward slashes. */
export const relativePosix = (from: string, to: string): string =>
	toPosix(relative(from, to));

/**
 * `file` relative to `dir` with forward slashes, or null when `file` is
 * `dir` itself or lies outside it.
 */
export function pathInside(dir: string, file: string): string | null {
	const rel = relative(dir, file);
	const outside = rel === "" || rel === ".." || rel.startsWith(PARENT);
	return outside || isAbsolute(rel) ? null : toPosix(rel);
}
