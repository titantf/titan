// "Exactly one instance per Steam account", enforced twice: a lock file in
// DATA_DIR (same host / same volume) and the backend lease (any host, see
// monitor.ts). Two bots on one account kick each other off Steam forever
// and race on the refresh token file.
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export class InstanceLockError extends Error {
	readonly pid: number;
	constructor(pid: number, options: { cause?: unknown } = {}) {
		super(`another trade bot process (pid ${pid}) uses this DATA_DIR`, options);
		this.name = "InstanceLockError";
		this.pid = pid;
	}
}

const defaultIsAlive = (pid: number): boolean => {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
};

export interface InstanceLock {
	release: () => void;
}

/**
 * Take DATA_DIR/instance.lock. A lock left by a dead process (crash) or by
 * our own pid (container restart: pid 1 again) is taken over.
 */
export function acquireInstanceLock(
	dataDir: string,
	options: { isAlive?: (pid: number) => boolean; pid?: number } = {}
): InstanceLock {
	if (dataDir === "none") {
		return {
			release() {
				// no persistence, no lock (the backend lease still applies)
			},
		};
	}
	const pid = options.pid ?? process.pid;
	const isAlive = options.isAlive ?? defaultIsAlive;
	const file = join(dataDir, "instance.lock");
	try {
		writeFileSync(file, String(pid), { flag: "wx", mode: 0o600 });
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "EEXIST") {
			throw error;
		}
		const holder = Number.parseInt(readFileSync(file, "utf8").trim(), 10);
		if (Number.isInteger(holder) && holder !== pid && isAlive(holder)) {
			throw new InstanceLockError(holder, { cause: error });
		}
		writeFileSync(file, String(pid), { mode: 0o600 });
	}
	return {
		release() {
			if (
				existsSync(file) &&
				readFileSync(file, "utf8").trim() === String(pid)
			) {
				rmSync(file, { force: true });
			}
		},
	};
}
