/// <reference types="bun" />
import { describe, expect, mock, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { createQueryClient } from "@/components/providers";
import {
	FULL_SIGN_IN_LABEL,
	FULL_SIGN_IN_LINE,
	FULL_SIGN_IN_TOAST_ID,
	FullSignInError,
} from "@/lib/full-sign-in";
import { toast } from "@/lib/toast";

const SOURCE_RE = /\.tsx?$/;
const SONNER_IMPORT_RE = /from\s+"sonner"/;
const CUSTOM_RE = /toast\.custom\(/;
const CARD_IMPORT_RE = /from\s+"@hype\/ui\/components\/toast-card"/;

interface ToastOptions {
	action?: { label?: unknown };
	id?: unknown;
	style?: Record<string, string>;
}

// What reaches Sonner: the kind of toast, its message and its options.
const calls: { kind: string; message: unknown; options?: ToastOptions }[] = [];
const record =
	(kind: string) =>
	(message: unknown, options?: ToastOptions): void => {
		calls.push({ kind, message, options });
	};
/** Toasts reach Sonner once it has loaded. */
const shown = () => new Promise((done) => setTimeout(done, 20));
mock.module("sonner", () => ({
	toast: Object.assign(record("plain"), {
		custom: record("custom"),
		dismiss: () => undefined,
		error: record("error"),
		info: record("info"),
		loading: record("loading"),
		message: record("message"),
		success: record("success"),
		warning: record("warning"),
	}),
}));

/** Every source file of the site and the pages it shares with Desktop. */
function sources(): { path: string; text: string }[] {
	const src = fileURLToPath(new URL("../", import.meta.url));
	const files: { path: string; text: string }[] = [];
	const walk = (dir: string) => {
		for (const name of readdirSync(dir)) {
			const path = join(dir, name);
			if (statSync(path).isDirectory()) {
				walk(path);
			} else if (SOURCE_RE.test(name) && !name.includes(".test.")) {
				files.push({ path, text: readFileSync(path, "utf8") });
			}
		}
	};
	walk(src);
	// The pages the site shares with Titan Desktop (#677).
	walk(join(src, "../../../packages/site/src"));
	return files;
}

describe("lazy toast", () => {
	test("returns the caller's id, or a new one per toast", () => {
		expect(toast.success("Saved", { id: "save" })).toBe("save");
		const first = toast.error("Failed");
		const second = toast("Hello");
		expect(first).not.toBe(second);
		expect(toast.custom(() => <span />, { id: 7 })).toBe(7);
		expect(toast.dismiss("save")).toBe("save");
	});

	test("only lib/toast.ts imports Sonner (it stays out of first-load JS)", () => {
		const offenders = sources()
			.filter(
				(f) =>
					!f.path.endsWith(join("lib", "toast.ts")) &&
					SONNER_IMPORT_RE.test(f.text)
			)
			.map((f) => f.path);
		expect(offenders).toEqual([]);
	});

	test("every toast gets a badge, and its timer runs for its own time", async () => {
		calls.length = 0;
		toast("Plain");
		toast.message("Message");
		toast("With its own icon", { icon: <span /> });
		toast.success("Longer", { duration: 6000 });
		toast.custom(() => <span />, { duration: Number.POSITIVE_INFINITY });
		await shown();
		expect(calls.map((c) => c.kind)).toEqual([
			"info",
			"info",
			"plain",
			"success",
			"custom",
		]);
		expect(calls[3]?.options?.style?.["--toast-ms"]).toBe("6000ms");
		expect(calls[4]?.options?.style?.["--toast-ring"]).toBe("none");
	});

	test("the in-game sign-in's refusal gets Continue with Steam", async () => {
		await shown();
		calls.length = 0;
		expect(toast.error(FULL_SIGN_IN_LINE, { id: "save" })).toBe(
			FULL_SIGN_IN_TOAST_ID
		);
		toast.error("Couldn't save", { description: FULL_SIGN_IN_LINE });
		toast.error("Couldn't save", { id: "save" });
		await shown();
		expect(calls.map((c) => [c.message, c.options?.id])).toEqual([
			[FULL_SIGN_IN_LINE, FULL_SIGN_IN_TOAST_ID],
			[FULL_SIGN_IN_LINE, FULL_SIGN_IN_TOAST_ID],
			["Couldn't save", "save"],
		]);
		expect(calls.map((c) => c.options?.action?.label)).toEqual([
			FULL_SIGN_IN_LABEL,
			FULL_SIGN_IN_LABEL,
			undefined,
		]);
	});

	test("a refused mutation shows it, also with its own onError", async () => {
		await shown();
		calls.length = 0;
		const client = createQueryClient();
		const run = (meta?: { silent: boolean }) =>
			client
				.getMutationCache()
				.build(client, {
					meta,
					mutationFn: () => Promise.reject(new FullSignInError()),
					onError: () => undefined,
				})
				.execute(undefined)
				.catch(() => undefined);
		await run();
		await run({ silent: true });
		await shown();
		expect(calls.map((c) => c.options?.id)).toEqual([FULL_SIGN_IN_TOAST_ID]);
	});

	test("every custom toast is the shared titan toast (ToastCard)", () => {
		const offenders = sources()
			.filter(
				(f) =>
					!f.path.endsWith(join("lib", "toast.ts")) &&
					CUSTOM_RE.test(f.text) &&
					!CARD_IMPORT_RE.test(f.text)
			)
			.map((f) => f.path);
		expect(offenders).toEqual([]);
	});
});
