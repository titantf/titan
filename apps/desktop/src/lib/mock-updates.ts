// Browser mock of the background updater (src-tauri/src/updater.rs), split
// out of mock.ts. Scenarios: `update-downloading`, `update-ready`.
import type { Commands, UpdateStatus } from "./types";

const MB = 1024 * 1024;
const CURRENT = "0.1.0";
const NEXT = "0.1.1";

type UpdaterCommands = {
	[K in
		| "check_for_update"
		| "dismiss_update"
		| "install_update"
		| "update_status"]: (
		args: Commands[K]["args"]
	) => Commands[K]["result"] | Promise<Commands[K]["result"]>;
};

function initialStatus(scenarios: ReadonlySet<string>): UpdateStatus {
	const base = {
		configured: true,
		currentVersion: CURRENT,
		later: false,
	} as const;
	if (scenarios.has("update-ready")) {
		return { ...base, notes: null, phase: "ready", version: NEXT };
	}
	if (scenarios.has("update-downloading")) {
		return {
			...base,
			downloaded: 18 * MB,
			phase: "downloading",
			total: 42 * MB,
			version: NEXT,
		};
	}
	return { ...base, configured: false, phase: "idle" };
}

export function createUpdaterMock(
	scenarios: ReadonlySet<string>,
	emit: (event: "updater://status", status: UpdateStatus) => void,
	fail: (code: string, message: string) => Error
) {
	let status = initialStatus(scenarios);
	const set = (next: UpdateStatus) => {
		status = next;
		emit("updater://status", next);
	};
	const commands: UpdaterCommands = {
		check_for_update: () => {
			const busy = status.phase === "ready" || status.phase === "downloading";
			if (status.configured && !busy) {
				set({ ...status, phase: "upToDate" });
			}
			return status;
		},
		dismiss_update: () => {
			set({ ...status, later: true });
			return status;
		},
		install_update: async () => {
			if (status.phase !== "ready") {
				throw fail(
					"UPDATER",
					"There's no downloaded update to install. Check for updates again."
				);
			}
			// The real app restarts into the new version; the mock just moves on.
			await new Promise((r) => setTimeout(r, 600));
			set({
				configured: true,
				currentVersion: status.version,
				later: false,
				phase: "upToDate",
			});
			return null;
		},
		update_status: () => status,
	};
	return { commands, status: () => status };
}
