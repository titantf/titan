/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { MediaUpload } from "@hype/contracts/media-uploads";

import type { UploadOptions } from "@/lib/media-upload";
import {
	createAttachments,
	editedContent,
	MAX_ATTACHED,
	picturesLength,
	splitPictures,
	storedUrl,
	withPictures,
} from "@/lib/picture-attachments";

const A = "https://media.example.com/uploads/a.webp";
const B = "https://media.example.com/uploads/b.webp";

const photo = (name: string) => new File(["x"], name, { type: "image/png" });
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A store with a server that answers when the test says so. */
function setup(posted: readonly string[] = []) {
	const sending: {
		fail: (reason: unknown) => void;
		finish: () => void;
		name: string;
		options: UploadOptions;
	}[] = [];
	const removed: string[] = [];
	const released: string[] = [];
	const store = createAttachments(
		{
			errorText: (error) => (error as Error).message,
			preview: (file) => `blob:${file.name}`,
			release: (preview) => released.push(preview),
			remove: (id, leaving) => {
				removed.push(leaving ? `${id} (leaving)` : id);
				return Promise.reject(new Error("nobody hears of this"));
			},
			upload: (file, options) =>
				new Promise<MediaUpload>((resolve, reject) => {
					sending.push({
						fail: reject,
						finish: () =>
							resolve({
								id: file.name,
								url: `https://media.example.com/${file.name}`,
							} as MediaUpload),
						name: file.name,
						options,
					});
				}),
		},
		posted
	);
	const states = () => store.get().map(({ state }) => state);
	/** Add pictures and let the server take them all. */
	const stored = async (...names: string[]) => {
		store.add(names.map(photo));
		for (const _ of names) {
			sending.at(-1)?.finish();
			// biome-ignore lint/performance/noAwaitInLoops: they go out one after another
			await settle();
		}
	};
	const first = () => store.get()[0]?.id ?? "";
	return { first, released, removed, sending, states, store, stored };
}

describe("the pictures of a draft", () => {
	test("go out one after another, with their progress", async () => {
		const { sending, states, store } = setup();
		expect(store.add([photo("1"), photo("2")])).toBe(0);
		expect(states()).toEqual(["uploading", "waiting"]);
		sending[0]?.options.onProgress?.(0.4);
		expect(store.get()[0]?.progress).toBe(0.4);
		sending[0]?.finish();
		await settle();
		expect(states()).toEqual(["done", "uploading"]);
		expect(sending.map(({ name }) => name)).toEqual(["1", "2"]);
	});

	test("the draft changes with every step", async () => {
		const { store, stored } = setup();
		let changes = 0;
		const stop = store.subscribe(() => {
			changes += 1;
		});
		await stored("1");
		expect(changes).toBeGreaterThan(2);
		const before = changes;
		stop();
		store.clear();
		expect(changes).toBe(before);
	});

	test("no more than the most at once", () => {
		const { store } = setup();
		const many = Array.from({ length: MAX_ATTACHED + 2 }, (_, i) =>
			photo(String(i))
		);
		expect(store.add(many)).toBe(2);
		expect(store.add([photo("one more")])).toBe(1);
		expect(store.get()).toHaveLength(MAX_ATTACHED);
	});

	test("a failed one says why, holds nobody up, and can be tried again", async () => {
		const { first, sending, states, store } = setup();
		store.add([photo("1"), photo("2")]);
		sending[0]?.fail(new Error("No room"));
		await settle();
		expect(store.get()[0]?.error).toBe("No room");
		expect(states()).toEqual(["failed", "uploading"]);
		store.retry(first());
		expect(states()).toEqual(["waiting", "uploading"]);
		sending[1]?.finish();
		await settle();
		expect(states()).toEqual(["uploading", "done"]);
		expect(store.get()[0]?.error).toBeNull();
	});
});

describe("a picture that is taken out", () => {
	test("a stored one is deleted", async () => {
		const { first, released, removed, store, stored } = setup();
		await stored("1");
		store.remove(first());
		expect(store.get()).toEqual([]);
		expect(removed).toEqual(["1"]);
		expect(released).toEqual(["blob:1"]);
	});

	test("one on its way is stopped, and the next one goes", () => {
		const { first, removed, sending, states, store } = setup();
		store.add([photo("1"), photo("2")]);
		store.remove(first());
		expect(sending[0]?.options.signal?.aborted).toBe(true);
		expect(states()).toEqual(["uploading"]);
		expect(sending[1]?.name).toBe("2");
		expect(removed).toEqual([]);
	});

	test("one that is all sent is waited for, then deleted", async () => {
		const { first, removed, sending, store } = setup();
		store.add([photo("1")]);
		sending[0]?.options.onProgress?.(1);
		store.remove(first());
		expect(sending[0]?.options.signal?.aborted).toBe(false);
		sending[0]?.finish();
		await settle();
		expect(store.get()).toEqual([]);
		expect(removed).toEqual(["1"]);
	});

	test("a dropped draft and a closed page delete them all", async () => {
		const dropped = setup();
		await dropped.stored("1", "2");
		dropped.store.clear();
		expect(dropped.removed).toEqual(["1", "2"]);
		const closed = setup();
		await closed.stored("3");
		closed.store.close();
		expect(closed.removed).toEqual(["3"]);
	});

	test("leaving the site deletes them; coming back sends them again", async () => {
		const { removed, sending, states, store, stored } = setup();
		await stored("1");
		store.leaving();
		expect(removed).toEqual(["1 (leaving)"]);
		store.returned();
		expect(states()).toEqual(["uploading"]);
		expect(sending).toHaveLength(2);
	});
});

describe("a post that goes out", () => {
	test("its pictures stay, and the draft is empty again", async () => {
		const { removed, store, stored } = setup();
		await stored("1");
		const sent = store.send();
		// Left while the post was on its way: it may have arrived.
		store.leaving();
		store.posted(sent);
		expect(store.get()).toEqual([]);
		store.close();
		expect(removed).toEqual([]);
	});

	test("refused: they are the draft's again and can be deleted", async () => {
		const { first, removed, store, stored } = setup();
		await stored("1");
		store.failed(store.send(), false);
		store.remove(first());
		expect(removed).toEqual(["1"]);
	});

	test("nobody knows whether it arrived: the files stay", async () => {
		const { first, removed, store, stored } = setup();
		await stored("1");
		store.failed(store.send(), true);
		expect(store.get()).toHaveLength(1);
		store.remove(first());
		expect(removed).toEqual([]);
	});
});

describe("a picture that is moved", () => {
	const names = (store: ReturnType<typeof setup>["store"]) =>
		store.get().map(({ file }) => file?.name);

	test("takes its new place, and the post's pictures follow", async () => {
		const { store, stored } = setup();
		await stored("1", "2", "3");
		const third = store.get()[2]?.id ?? "";
		store.move(third, 0);
		expect(names(store)).toEqual(["3", "1", "2"]);
		const urls = store.get().flatMap(({ upload }) => upload?.url ?? []);
		expect(withPictures("hi", urls)).toBe(
			[
				"hi",
				"![](https://media.example.com/3)",
				"![](https://media.example.com/1)",
				"![](https://media.example.com/2)",
			].join("\n\n")
		);
	});

	test("stays inside the row, and nothing is uploaded again", async () => {
		const { first, sending, store, stored } = setup();
		await stored("1", "2");
		store.move(first(), 9);
		expect(names(store)).toEqual(["2", "1"]);
		store.move(first(), -3);
		expect(names(store)).toEqual(["2", "1"]);
		store.move("nobody", 0);
		expect(names(store)).toEqual(["2", "1"]);
		expect(sending).toHaveLength(2);
	});

	test("one on its way goes on uploading where it now stands", () => {
		const { first, sending, states, store } = setup();
		store.add([photo("1"), photo("2")]);
		store.move(first(), 1);
		expect(states()).toEqual(["waiting", "uploading"]);
		expect(sending.map(({ name }) => name)).toEqual(["1"]);
	});
});

describe("a comment, shown before the server has it", () => {
	test("takes its pictures along at once", async () => {
		const { removed, store, stored } = setup();
		await stored("1");
		const sent = store.take();
		expect(store.get()).toEqual([]);
		store.posted(sent);
		expect(removed).toEqual([]);
	});

	test("refused: back in front of what was added since", async () => {
		const { removed, store, stored } = setup();
		await stored("1");
		const sent = store.take();
		store.putBack(sent, false, true);
		expect(store.get().map(({ upload }) => upload?.id)).toEqual(["1"]);
		store.clear();
		expect(removed).toEqual(["1"]);
	});

	test("refused with a new draft begun, or the page gone: deleted", async () => {
		const { removed, store, stored } = setup();
		await stored("1");
		store.putBack(store.take(), false, false);
		expect(removed).toEqual(["1"]);
		await stored("2");
		const sent = store.take();
		store.close();
		store.putBack(sent, false, true);
		expect(removed).toEqual(["1", "2"]);
	});

	test("nobody knows, and no draft to go back to: the files stay", async () => {
		const { removed, store, stored } = setup();
		await stored("1");
		store.putBack(store.take(), true, false);
		expect(removed).toEqual([]);
	});
});

describe("pictures in the text", () => {
	test("below the words, or alone", () => {
		expect(withPictures(" hi ", [A, B])).toBe(`hi\n\n![](${A})\n\n![](${B})`);
		expect(withPictures("", [A])).toBe(`![](${A})`);
		expect(withPictures("hi", [])).toBe("hi");
		expect(withPictures("  ", [])).toBe("");
	});

	test("count toward the limit of the text", () => {
		expect(picturesLength([])).toBe(0);
		expect("hi".length + picturesLength([A, B])).toBe(
			withPictures("hi", [A, B]).length
		);
	});

	test("are found again", () => {
		for (const [text, urls] of [
			["hi", [A, B]],
			["", [A]],
			["two\n\nlines", []],
		] as const) {
			expect(splitPictures(withPictures(text, urls))).toEqual({
				text,
				urls: [...urls],
			});
		}
		// One inside the words stays there.
		expect(splitPictures(`![](${A}) hi`).urls).toEqual([]);
	});
});

describe("the pictures of a post that is edited (#1574)", () => {
	const urlsOf = (store: ReturnType<typeof setup>["store"]) =>
		store.get().map(storedUrl);

	test("are there at once, in the post's order, and can be moved", () => {
		const { sending, states, store } = setup([A, B]);
		expect(states()).toEqual(["done", "done"]);
		expect(urlsOf(store)).toEqual([A, B]);
		store.move(store.get()[1]?.id ?? "", 0);
		expect(urlsOf(store)).toEqual([B, A]);
		expect(sending).toHaveLength(0);
	});

	test("a new one goes below them, and only that one is uploaded", async () => {
		const { sending, store, stored } = setup([A]);
		await stored("new");
		expect(sending.map(({ name }) => name)).toEqual(["new"]);
		expect(urlsOf(store)).toEqual([A, "https://media.example.com/new"]);
	});

	test("their files are never deleted, whatever happens to the edit", async () => {
		const { first, removed, released, store, stored } = setup([A, B]);
		await stored("new");
		store.leaving();
		expect(removed).toEqual(["new (leaving)"]);
		store.failed(store.send(), false);
		store.remove(first());
		expect(urlsOf(store)).toEqual([B, "https://media.example.com/new"]);
		store.clear();
		expect(removed).toEqual(["new (leaving)", "new"]);
		expect(released).toEqual(["blob:new"]);
	});

	test("they are still there when a hidden page comes back", () => {
		const { sending, store } = setup([A, B]);
		store.close();
		store.open();
		store.returned();
		expect(urlsOf(store)).toEqual([A, B]);
		expect(sending).toHaveLength(0);
	});
});

describe("an edited post (#1574)", () => {
	const reopen = (message: string) => {
		const { text, urls } = splitPictures(message);
		return editedContent(message, text, urls);
	};

	test("saved again without a change it is the same, letter for letter", () => {
		for (const message of [
			"just words",
			`words\n\n![](${A})\n\n![](${B})`,
			`![](${A})`,
			`above\n\n![](${A})\n\nbelow`,
			`above ![](${A}) beside\n\n![](${B})`,
			`odd  spacing \n\n\n\n![](${A})\n\n\n![](${B})`,
			"look: https://example.com/page",
		]) {
			expect(reopen(message)).toBe(message);
		}
	});

	test("a new order keeps the words, and pictures between them stay", () => {
		const message = `above ![](${A})\n\nbelow\n\n![](${A})\n\n![](${B})`;
		const { text, urls } = splitPictures(message);
		expect(editedContent(message, text, urls.toReversed())).toBe(
			`above ![](${A})\n\nbelow\n\n![](${B})\n\n![](${A})`
		);
	});

	test("without its pictures only the words are left", () => {
		const message = `words\n\n![](${A})`;
		expect(editedContent(message, "words", [])).toBe("words");
	});
});
