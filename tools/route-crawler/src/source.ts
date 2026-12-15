/**
 * Where the crawler reads the code it crawls: a git ref of the repo (the
 * default, `--ref origin/main`), never the working tree, which may hold
 * another branch. Paths are repo-relative with `/`. Tests use `memorySource`.
 */
import { execFileSync } from "node:child_process";

export interface CodeSource {
	/** Every file under `dir` (recursive), repo-relative. */
	files: (dir: string) => string[];
	/** What the source reads from, for the report header. */
	label: string;
	/** Text of one file, null when it does not exist. */
	read: (path: string) => string | null;
}

const TRAILING_SLASH = /\/$/;
const norm = (dir: string) => dir.replace(TRAILING_SLASH, "");

/** Files of `ref` in the repo at `root`, read with git (cached per run). */
export function gitSource(root: string, ref: string): CodeSource {
	const git = (args: string[]) =>
		execFileSync("git", ["-C", root, ...args], {
			encoding: "utf8",
			maxBuffer: 256 * 1024 * 1024,
		});
	const commit = git(["rev-parse", "--verify", `${ref}^{commit}`]).trim();
	const all = git(["ls-tree", "-r", "--name-only", commit])
		.split("\n")
		.filter(Boolean);
	const known = new Set(all);
	const texts = new Map<string, string | null>();
	return {
		files: (dir) => {
			const prefix = `${norm(dir)}/`;
			return all.filter((path) => path.startsWith(prefix));
		},
		label: `${ref} (${commit.slice(0, 9)})`,
		read: (path) => {
			if (!known.has(path)) {
				return null;
			}
			let text = texts.get(path);
			if (text === undefined) {
				text = git(["show", `${commit}:${path}`]);
				texts.set(path, text);
			}
			return text;
		},
	};
}

/** In-memory files (tests). */
export function memorySource(files: Record<string, string>): CodeSource {
	const paths = Object.keys(files).sort();
	return {
		files: (dir) => {
			const prefix = `${norm(dir)}/`;
			return paths.filter((path) => path.startsWith(prefix));
		},
		label: "memory",
		read: (path) => files[path] ?? null,
	};
}

/** Directory part of a repo-relative path. */
export const dirOf = (path: string) => path.slice(0, path.lastIndexOf("/"));
