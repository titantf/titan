// Persists the Steam refresh token (so restarts do not need a fresh 2FA
// login) in DATA_DIR with owner-only permissions: dir 0700, file 0600,
// atomic replace. DATA_DIR=none disables persistence.
import {
	chmodSync,
	existsSync,
	mkdirSync,
	readFileSync,
	renameSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";

export interface TokenStore {
	clear: () => void;
	read: () => string | null;
	write: (token: string) => void;
}

export const nullTokenStore: TokenStore = {
	clear() {
		// nothing persisted
	},
	read: () => null,
	write() {
		// persistence disabled
	},
};

export class FileTokenStore implements TokenStore {
	private readonly dir: string;
	private readonly file: string;
	private readonly onWarn: (message: string) => void;

	constructor(
		dir: string,
		onWarn: (message: string) => void = () => undefined
	) {
		this.dir = dir;
		this.file = join(dir, "refresh-token");
		this.onWarn = onWarn;
		mkdirSync(dir, { mode: 0o700, recursive: true });
		chmodSync(dir, 0o700);
	}

	get path(): string {
		return this.file;
	}

	read(): string | null {
		if (!existsSync(this.file)) {
			return null;
		}
		const mode = statSync(this.file).mode % 0o1000;
		// any group/other permission bit set (mode % 0o100 = the "other+group" part)
		if (mode % 0o100 !== 0) {
			this.onWarn(
				`refresh token file had mode ${mode.toString(8)}; fixing to 600`
			);
			chmodSync(this.file, 0o600);
		}
		const token = readFileSync(this.file, "utf8").trim();
		return token || null;
	}

	write(token: string): void {
		const tmp = join(this.dir, `.refresh-token.${process.pid}.tmp`);
		writeFileSync(tmp, token, { encoding: "utf8", mode: 0o600 });
		chmodSync(tmp, 0o600);
		renameSync(tmp, this.file);
	}

	clear(): void {
		rmSync(this.file, { force: true });
	}
}

export const createTokenStore = (
	dataDir: string,
	onWarn?: (message: string) => void
): TokenStore =>
	dataDir === "none" ? nullTokenStore : new FileTokenStore(dataDir, onWarn);
