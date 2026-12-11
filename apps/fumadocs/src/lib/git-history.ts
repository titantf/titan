import { spawnSync } from "node:child_process";

/**
 * Whether `git` runs here and `cwd` sits inside a Git work tree.
 *
 * fumadocs-mdx reads page dates with `git log` and fails the whole build when
 * there is no git binary at all (the Docker build stage), so the docs turn
 * `lastModified` on only when this is true. A missing binary or a copy without
 * `.git` gives false, never an error.
 *
 * `gitBinary` exists for the tests: an empty PATH does not hide git on every
 * platform, so they name a binary that cannot exist instead.
 */
export function hasGitHistory(
	cwd: string = process.cwd(),
	gitBinary = "git"
): boolean {
	const result = spawnSync(gitBinary, ["rev-parse", "--is-inside-work-tree"], {
		cwd,
		stdio: "ignore",
		timeout: 5000,
	});
	return result.status === 0;
}
