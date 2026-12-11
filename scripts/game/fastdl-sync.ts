/**
 * FastDL publisher: copies game content to the bucket behind zeus.titan.tf
 * (docs/ops/fastdl.md).
 *
 * Players download custom maps, materials, models, sounds and particles from
 * `sv_downloadurl` (https://zeus.titan.tf/tf/). The client asks for
 * `<file>.bz2` first, so every file is stored bzip2-compressed under
 * `tf/<folder>/<path>.bz2`, readable by everyone, with the SHA-256 of the
 * uncompressed file in the object's metadata (`src-sha256`).
 *
 *   bun scripts/game/fastdl-sync.ts [<tf dir>] [options]
 *
 *   <tf dir>            a `tf` folder (default game/tf); only its maps,
 *                       materials, models, sound and particles are read
 *   --only a,b          only these folders
 *   --apply             upload; without it the run only prints the plan
 *   --overwrite         also replace files whose content changed (see below)
 *   --verify            compare files uploaded by older tools byte for byte
 *                       (downloads them); implied by --overwrite
 *   --plain             also store the uncompressed file next to the .bz2
 *   --delete            delete bucket files that no longer exist locally
 *   --delete-max N      refuse --delete when more than N files would go
 *                       (default 20). Two limits no option lifts: never more
 *                       than 100 files a run, never more than half of the
 *                       bucket files in the folders of the run
 *   --concurrency N     parallel transfers (default 4)
 *
 * Rules the script keeps:
 *   - Nothing is written without --apply, nothing is replaced without
 *     --overwrite, nothing is deleted without --delete.
 *   - A file is "same" when the bucket object carries this file's SHA-256, or
 *     when its ETag is the MD5 of our own bzip2 output. An object from an
 *     older tool that matches neither is "unverified" and left alone, unless
 *     --verify or --overwrite downloads it and compares the content.
 *   - Clients and two caches (Cloudflare, the DigitalOcean CDN: 7 days each)
 *     keep a file under its name. Give changed content a NEW name; when a
 *     file must be replaced, the run prints the addresses to purge.
 *   - Folder markers, `*.bz2`, `*.ztmp`, sync-conflict copies, dotfiles and
 *     empty files are never uploaded.
 *
 * Environment (the key must be limited to the one bucket; never commit it):
 *   FASTDL_ACCESS_KEY_ID
 *   FASTDL_SECRET_ACCESS_KEY  or  FASTDL_SECRET_ACCESS_KEY_FILE (path)
 *   FASTDL_ENDPOINT   default https://<CLOUDFLARE_ACCOUNT_ID>.r2.cloudflarestorage.com (R2);
 *                     one of the two must be set
 *   FASTDL_REGION     default auto
 *   FASTDL_BUCKET     default titan-fastdl (the old DigitalOcean bucket zeus.titan is only the read fallback)
 *   FASTDL_PREFIX     default tf/
 *   FASTDL_ACL        default "" (no ACL header; R2 has no object ACLs, the zeus-fastdl Worker serves the files)
 *   FASTDL_PUBLIC_URL default https://zeus.titan.tf (only for the purge list)
 *
 * Needs the `bzip2` program. Exit 0: done (or plan printed); 1: a transfer
 * failed; 2: usage, configuration or a refused delete.
 */
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { which } from "bun";
import type { PlanItem, RemoteObject, State } from "./fastdl/plan";
import {
	classify,
	collectLocal,
	deleteRefusal,
	FOLDERS,
	hashFile,
	isSafeRel,
	keyFor,
	MD5_ETAG_RE,
	orphans,
	run,
} from "./fastdl/plan";
import { encodePath } from "./fastdl/sigv4";
import type { Config } from "./fastdl/store";
import { Store } from "./fastdl/store";

const TRAILING_SLASHES_RE = /\/+$/u;

async function pool<T>(
	items: T[],
	size: number,
	work: (item: T) => Promise<void>
): Promise<string[]> {
	const errors: string[] = [];
	let next = 0;
	const worker = async () => {
		while (next < items.length) {
			const item = items[next] as T;
			next += 1;
			try {
				await work(item);
			} catch (error) {
				errors.push(error instanceof Error ? error.message : String(error));
			}
		}
	};
	await Promise.all(Array.from({ length: Math.max(1, size) }, worker));
	return errors;
}

interface Options {
	apply: boolean;
	concurrency: number;
	delete: boolean;
	deleteMax: number;
	folders: string[];
	overwrite: boolean;
	plain: boolean;
	tfDir: string;
	verify: boolean;
}

function usage(message: string): never {
	console.error(`fastdl-sync: ${message}`);
	console.error(
		"usage: bun scripts/game/fastdl-sync.ts [<tf dir>] [--only a,b] [--apply] [--overwrite] [--verify] [--plain] [--delete [--delete-max N]] [--concurrency N]"
	);
	process.exit(2);
}

function parseArgs(argv: string[]): Options {
	const options: Options = {
		apply: false,
		concurrency: 4,
		delete: false,
		deleteMax: 20,
		folders: FOLDERS,
		overwrite: false,
		plain: false,
		tfDir: "game/tf",
		verify: false,
	};
	const count = (name: string, value: string | undefined): number => {
		const n = Number(value);
		if (!Number.isInteger(n) || n < 1) {
			usage(`${name} needs a whole number above 0`);
		}
		return n;
	};
	for (let i = 0; i < argv.length; i += 1) {
		const arg = argv[i] as string;
		if (arg === "--apply") {
			options.apply = true;
		} else if (arg === "--overwrite") {
			options.overwrite = true;
			options.verify = true;
		} else if (arg === "--verify") {
			options.verify = true;
		} else if (arg === "--plain") {
			options.plain = true;
		} else if (arg === "--delete") {
			options.delete = true;
		} else if (arg === "--delete-max") {
			i += 1;
			options.deleteMax = count(arg, argv[i]);
		} else if (arg === "--concurrency") {
			i += 1;
			options.concurrency = count(arg, argv[i]);
		} else if (arg === "--only") {
			i += 1;
			const wanted = (argv[i] ?? "").split(",").filter(Boolean);
			const unknown = wanted.filter((f) => !FOLDERS.includes(f));
			if (wanted.length === 0 || unknown.length > 0) {
				usage(`--only takes folders of: ${FOLDERS.join(", ")}`);
			}
			options.folders = wanted;
		} else if (arg.startsWith("--")) {
			usage(`unknown option ${arg}`);
		} else {
			options.tfDir = arg;
		}
	}
	return options;
}

function readConfig(env: Record<string, string | undefined>): Config {
	const secretFile = env.FASTDL_SECRET_ACCESS_KEY_FILE;
	const secretAccessKey =
		env.FASTDL_SECRET_ACCESS_KEY ??
		(secretFile ? readFileSync(secretFile, "utf8").trim() : "");
	const accessKeyId = env.FASTDL_ACCESS_KEY_ID ?? "";
	if (!(accessKeyId && secretAccessKey)) {
		usage(
			"set FASTDL_ACCESS_KEY_ID and FASTDL_SECRET_ACCESS_KEY (or FASTDL_SECRET_ACCESS_KEY_FILE)"
		);
	}
	const accountId = env.CLOUDFLARE_ACCOUNT_ID?.trim() ?? "";
	const endpoint = (
		env.FASTDL_ENDPOINT ??
		(accountId ? `https://${accountId}.r2.cloudflarestorage.com` : "")
	).replace(TRAILING_SLASHES_RE, "");
	if (!endpoint) {
		usage(
			"set FASTDL_ENDPOINT, or CLOUDFLARE_ACCOUNT_ID for the account's R2 address"
		);
	}
	if (!endpoint.startsWith("https://")) {
		usage("FASTDL_ENDPOINT must be an https address");
	}
	const prefix = env.FASTDL_PREFIX ?? "tf/";
	if (
		prefix !== "" &&
		!(prefix.endsWith("/") && isSafeRel(prefix.slice(0, -1)))
	) {
		usage("FASTDL_PREFIX must be empty or a path that ends in /");
	}
	return {
		accessKeyId,
		secretAccessKey,
		endpoint,
		prefix,
		acl: env.FASTDL_ACL ?? "",
		bucket: env.FASTDL_BUCKET ?? "titan-fastdl",
		region: env.FASTDL_REGION ?? "auto",
		publicUrl: (env.FASTDL_PUBLIC_URL ?? "https://zeus.titan.tf").replace(
			TRAILING_SLASHES_RE,
			""
		),
	};
}

async function main(): Promise<number> {
	const options = parseArgs(process.argv.slice(2));
	const config = readConfig(process.env);
	if (!which("bzip2")) {
		usage("the bzip2 program is not installed");
	}
	const store = new Store(config);
	const tmp = await mkdtemp(join(tmpdir(), "fastdl-"));
	let serial = 0;
	const scratch = () => {
		serial += 1;
		return join(tmp, `f${serial}`);
	};

	try {
		const local = await collectLocal(options.tfDir, options.folders);
		const remote = new Map<string, RemoteObject>();
		for (const folder of options.folders) {
			for (const [key, object] of await store.list(
				`${config.prefix}${folder}/`
			)) {
				remote.set(key, object);
			}
		}
		console.log(
			`${options.tfDir}: ${local.length} local files in ${options.folders.join(", ")}; bucket ${config.bucket}: ${remote.size} keys under ${config.prefix}{${options.folders.join(",")}}/`
		);

		const plan: PlanItem[] = [];
		const errors = await pool(local, options.concurrency, async (file) => {
			const key = keyFor(config.prefix, file.rel);
			const object = remote.get(key);
			if (!object) {
				plan.push({ file, key, state: "new" });
				return;
			}
			const sha256 = await hashFile(file.abs, "sha256");
			const stored = await store.storedSha256(key);
			let state = classify(object, { sha256 }, stored);
			if (state === "unverified" && MD5_ETAG_RE.test(object.etag)) {
				const packed = scratch();
				await run(["bzip2", "-9", "-c", file.abs], packed);
				state = classify(object, {
					sha256,
					md5Bz2: await hashFile(packed, "md5"),
				});
				await rm(packed, { force: true });
			}
			if (state === "unverified" && options.verify) {
				const packed = scratch();
				const plain = scratch();
				await store.download(key, packed);
				await run(["bzip2", "-d", "-c", packed], plain);
				state =
					(await hashFile(plain, "sha256")) === sha256 ? "same" : "changed";
				await rm(packed, { force: true });
				await rm(plain, { force: true });
			}
			plan.push({ file, key, state });
		});
		plan.sort((a, b) => a.key.localeCompare(b.key));

		const of = (state: State) => plan.filter((p) => p.state === state);
		for (const state of ["new", "changed", "unverified"] as const) {
			for (const item of of(state)) {
				console.log(`${state.padEnd(10)} ${item.key}`);
			}
		}
		const wanted = new Set(local.map((f) => keyFor(config.prefix, f.rel)));
		if (options.plain) {
			for (const f of local) {
				wanted.add(keyFor(config.prefix, f.rel, false));
			}
		}
		const gone = orphans(remote.keys(), wanted);
		console.log(
			`plan: ${of("new").length} new, ${of("changed").length} changed, ${of("same").length} same, ${of("unverified").length} unverified (kept), ${gone.length} only in the bucket`
		);
		if (errors.length > 0) {
			for (const e of errors) {
				console.error(`error: ${e}`);
			}
			return 1;
		}

		const uploads = [...of("new"), ...(options.overwrite ? of("changed") : [])];
		if (of("changed").length > 0 && !options.overwrite) {
			console.log(
				"changed files are NOT replaced without --overwrite: clients and caches keep the old file under that name. Prefer a new name."
			);
		}
		const refusal = options.delete
			? deleteRefusal(
					gone.length,
					local.length,
					options.deleteMax,
					[...remote.keys()].filter((key) => !key.endsWith("/")).length
				)
			: undefined;
		if (refusal) {
			console.error(`delete refused: ${refusal}`);
			return 2;
		}
		if (options.delete) {
			for (const key of gone) {
				console.log(`delete     ${key}`);
			}
		}
		if (!options.apply) {
			console.log("nothing was written (no --apply)");
			return 0;
		}

		const failed = await pool(uploads, options.concurrency, async (item) => {
			const packed = scratch();
			await run(["bzip2", "-9", "-c", item.file.abs], packed);
			await store.put(item.key, packed, {
				"src-sha256": await hashFile(item.file.abs, "sha256"),
				"src-size": String(item.file.size),
			});
			await rm(packed, { force: true });
			if (options.plain) {
				await store.put(
					keyFor(config.prefix, item.file.rel, false),
					item.file.abs,
					{}
				);
			}
			console.log(`uploaded   ${item.key}`);
		});
		if (options.delete) {
			failed.push(
				...(await pool(gone, options.concurrency, async (key) => {
					await store.remove(key);
					console.log(`deleted    ${key}`);
				}))
			);
		}
		const stale = [
			...(options.overwrite ? of("changed").map((p) => p.key) : []),
			...(options.delete ? gone : []),
		];
		if (stale.length > 0) {
			console.log(
				"replaced or removed files: purge these at Cloudflare (docs/ops/fastdl.md):"
			);
			for (const key of stale) {
				console.log(`  ${config.publicUrl}/${encodePath(key)}`);
			}
		}
		for (const e of failed) {
			console.error(`error: ${e}`);
		}
		console.log(
			`done: ${uploads.length} uploads${options.delete ? ` and ${gone.length} deletes` : ""} tried, ${failed.length} errors`
		);
		return failed.length > 0 ? 1 : 0;
	} finally {
		await rm(tmp, { recursive: true, force: true });
	}
}

if (import.meta.main) {
	process.exit(await main());
}
