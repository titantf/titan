// The workspaces the check command (scripts/ci/check.ts) builds steps from:
// one test step per workspace with a `test` script, and one codegen step per
// workspace with a `postinstall` script.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./step";

export interface Workspace {
	/** Repo-relative folder, forward slashes. */
	dir: string;
	name: string;
}
export type TestWorkspace = Workspace;

/** Workspaces (apps/*, packages/*) whose package.json has `script`, in folder order. */
export function workspacesWith(script: string, root = ROOT): Workspace[] {
	const found: Workspace[] = [];
	for (const group of ["apps", "packages"]) {
		for (const entry of readdirSync(join(root, group)).sort()) {
			const manifest = join(root, group, entry, "package.json");
			if (!existsSync(manifest)) {
				continue;
			}
			const pkg = JSON.parse(readFileSync(manifest, "utf8")) as {
				name: string;
				scripts?: Record<string, string>;
			};
			if (pkg.scripts?.[script]) {
				found.push({ dir: `${group}/${entry}`, name: pkg.name });
			}
		}
	}
	return found;
}

/** Workspaces with a `test` script, in folder order. */
export function testWorkspaces(root = ROOT): Workspace[] {
	return workspacesWith("test", root);
}

/**
 * Workspaces that generate files in their own `postinstall` (apps/extension:
 * `wxt prepare` writes .wxt/tsconfig.json, which its tsconfig extends). The
 * server-side check installs with --ignore-scripts, so the check runs each of
 * them itself before the type check.
 */
export function codegenWorkspaces(root = ROOT): Workspace[] {
	return workspacesWith("postinstall", root);
}
