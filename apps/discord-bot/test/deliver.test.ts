// Card delivery: defer, then put the card into the reply through the
// interaction webhook; the embed when anything goes wrong.
import { describe, expect, test } from "bun:test";

import { createCardDelivery } from "../src/cards/deliver";
import {
	type CardRenderer,
	createCardRenderer,
	type RenderedCard,
} from "../src/cards/render";
import { createCommands } from "../src/commands";
import {
	type Interaction,
	interactionSchema,
	toWire,
} from "../src/interaction";
import { command, fakeBackend, ID } from "./fixtures";

const APP_ID = "400000000000000001";
const TOKEN = "aW50ZXJhY3Rpb246ZmFrZS10b2tlbi1kby1ub3QtbG9n";
const API = "https://discord.test/api/v10";
const ORIGINAL = `${API}/webhooks/${APP_ID}/${TOKEN}/messages/@original`;

const CARD: RenderedCard = {
	description: "Rank card",
	filename: "rank.png",
	height: 800,
	png: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
	width: 1600,
};

interface Sent {
	body: RequestInit["body"];
	method: string | undefined;
	url: string;
}

function setup(
	opts: {
		/** Statuses in order; null: the connection breaks. */
		answers?: (number | null)[];
		maxPending?: number;
		render?: CardRenderer["render"];
	} = {}
) {
	const sent: Sent[] = [];
	const logs: string[] = [];
	const sleeps: number[] = [];
	const answers = [...(opts.answers ?? [])];
	const delivery = createCardDelivery({
		apiBase: API,
		fetch: ((url: string, init?: RequestInit) => {
			sent.push({ body: init?.body, method: init?.method, url });
			const status = answers.length > 0 ? answers.shift() : 200;
			return status === null
				? Promise.reject(new Error(`socket closed: ${url}`))
				: Promise.resolve(new Response(null, { status }));
		}) as unknown as typeof fetch,
		log: (level, msg, fields) =>
			logs.push(`${level} ${msg} ${JSON.stringify(fields)}`),
		maxPending: opts.maxPending,
		renderer: { render: opts.render ?? (() => Promise.resolve(CARD)) },
		sleep: (ms) => {
			sleeps.push(ms);
			return Promise.resolve();
		},
	});
	const commands = createCommands({
		backend: fakeBackend().backend,
		color: 0x4b_de_ff,
		siteName: "Hype",
		siteUrl: "https://hype.example.com",
	});
	const handle = delivery.wrap(commands);
	const run = (payload: unknown) =>
		handle(interactionSchema.parse(payload) as Interaction);
	return { delivery, handle, logs, run, sent, sleeps };
}

const withToken = { application_id: APP_ID, token: TOKEN };

describe("card replies", () => {
	test("defer at once, then PATCH the card as multipart with payload_json", async () => {
		const { delivery, run, sent } = setup();
		const res = await run(command("rank", ID.alpha, undefined, withToken));
		expect(res).toEqual({ data: { allowed_mentions: { parse: [] } }, type: 5 });
		await delivery.drain();
		expect(sent).toHaveLength(1);
		const [patch] = sent;
		expect(patch?.method).toBe("PATCH");
		expect(patch?.url).toBe(ORIGINAL);
		const form = patch?.body as FormData;
		const payload = JSON.parse(String(form.get("payload_json")));
		expect(payload).toMatchObject({
			allowed_mentions: { parse: [] },
			attachments: [{ description: "Rank card", filename: "rank.png", id: 0 }],
			content: "",
			embeds: [],
		});
		expect(payload.components[0].components[0].label).toBe("View profile");
		const file = form.get("files[0]") as File;
		expect(file.name).toBe("rank.png");
		expect(file.type).toBe("image/png");
		expect([...new Uint8Array(await file.arrayBuffer())]).toEqual([
			...CARD.png,
		]);
	});

	test("a private reply stays private: the deferral is ephemeral", async () => {
		const { delivery, run } = setup();
		const res = await run(command("rank", ID.hidden, undefined, withToken));
		expect(res.type).toBe(5);
		expect(res.data?.flags).toBe(64);
		await delivery.drain();
	});

	test("works the same in a DM (no guild_id, caller in `user`)", async () => {
		const { delivery, run, sent } = setup();
		const res = await run(
			command("leaderboard", ID.nobody, undefined, {
				...withToken,
				guild_id: undefined,
				member: undefined,
				user: { id: ID.nobody },
			})
		);
		expect(res.type).toBe(5);
		await delivery.drain();
		expect(sent[0]?.url).toBe(ORIGINAL);
	});

	test("a DM gets the drawn card as a PNG file, not a link or an embed", async () => {
		const renderer = createCardRenderer({
			fetch: (() =>
				Promise.resolve(
					new Response(null, { status: 404 })
				)) as unknown as typeof fetch,
		});
		const { delivery, run, sent } = setup({ render: renderer.render });
		for (const name of ["rank", "profile", "season", "servers"]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential by design
			await run(
				command(name, ID.alpha, undefined, {
					...withToken,
					guild_id: undefined,
					member: undefined,
					user: { id: ID.alpha },
				})
			);
			// Real drawing: a slow machine may need more than a stopping bot waits.
			await delivery.drain(20_000);
			const form = sent.at(-1)?.body as FormData;
			const { embeds } = JSON.parse(String(form.get("payload_json")));
			expect(embeds).toEqual([]);
			const file = form.get("files[0]") as File;
			expect(file.name).toBe(`${name}.png`);
			const png = Buffer.from(await file.arrayBuffer());
			expect(png.subarray(1, 4).toString("ascii")).toBe("PNG");
			// Drawn at double size: wide enough to read on a phone.
			expect(png.readUInt32BE(16)).toBe(1600);
		}
		expect(sent).toHaveLength(4);
	}, 30_000);

	test("Discord not knowing the deferral yet (404) or a 5xx is retried", async () => {
		const { delivery, run, sent, sleeps } = setup({ answers: [404, 502, 200] });
		await run(command("leaderboard", ID.nobody, undefined, withToken));
		await delivery.drain();
		expect(sent).toHaveLength(3);
		expect(sleeps).toEqual([600, 600]);
		expect(sent.every((s) => s.body instanceof FormData)).toBe(true);
	});

	test("a broken connection is tried again, and the card still arrives", async () => {
		const { delivery, logs, run, sent, sleeps } = setup({
			answers: [null, null, 200],
		});
		await run(command("leaderboard", ID.nobody, undefined, withToken));
		await delivery.drain();
		expect(sent).toHaveLength(3);
		expect(sleeps).toEqual([600, 600]);
		expect(sent.every((s) => s.body instanceof FormData)).toBe(true);
		expect(logs).toEqual([]);
	});

	test("Discord out of reach: four tries for the card and four for the embed, no token logged", async () => {
		const { delivery, logs, run, sent } = setup({
			answers: new Array(8).fill(null),
		});
		await run(command("leaderboard", ID.nobody, undefined, withToken));
		await delivery.drain();
		expect(sent).toHaveLength(8);
		expect(logs.join("\n")).toContain("discord was not reached");
		expect(logs.join("\n")).not.toContain(TOKEN);
	});

	test("a failed render sends the embed instead, and logs no token", async () => {
		const { delivery, logs, run, sent } = setup({
			render: () => Promise.reject(new Error("resvg broke")),
		});
		await run(command("rank", ID.alpha, undefined, withToken));
		await delivery.drain();
		expect(sent).toHaveLength(1);
		const body = JSON.parse(String(sent[0]?.body));
		expect(body.embeds[0].title).toBe("Alpha");
		expect(body.content).toBe("");
		expect(body.allowed_mentions).toEqual({ parse: [] });
		expect(logs.join("\n")).toContain("resvg broke");
		expect(logs.join("\n")).not.toContain(TOKEN);
	});

	test("a bot that stops while the card is still being drawn sends the embed", async () => {
		const { delivery, run, sent } = setup({
			render: () => new Promise<RenderedCard>(() => undefined),
		});
		await run(command("rank", ID.alpha, undefined, withToken));
		await delivery.drain(10);
		expect(sent).toHaveLength(1);
		expect(sent[0]?.url).toBe(ORIGINAL);
		expect(JSON.parse(String(sent[0]?.body)).embeds[0].title).toBe("Alpha");
	});

	test("a refused upload (400) falls back to the embed once", async () => {
		const { delivery, run, sent } = setup({ answers: [400, 200] });
		await run(command("rank", ID.alpha, undefined, withToken));
		await delivery.drain();
		expect(sent).toHaveLength(2);
		expect(sent[0]?.body).toBeInstanceOf(FormData);
		expect(JSON.parse(String(sent[1]?.body)).embeds).toHaveLength(1);
	});
});

describe("when there is no card to send", () => {
	test("text replies and notices go out as they are, with no card field", async () => {
		const { run, sent } = setup();
		const res = await run(command("link", ID.alpha, undefined, withToken));
		expect(res.type).toBe(4);
		expect(res).not.toHaveProperty("card");
		expect(sent).toHaveLength(0);
	});

	test("without a usable interaction token the embed is sent at once", async () => {
		const { run, sent } = setup();
		for (const over of [
			{},
			{ ...withToken, token: "bad/../token" },
			{ ...withToken, application_id: "x" },
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential by design
			const res = await run(command("rank", ID.alpha, undefined, over));
			expect(res.type).toBe(4);
			expect(res).not.toHaveProperty("card");
			expect(res.data?.embeds).toHaveLength(1);
		}
		expect(sent).toHaveLength(0);
	});

	test("with too many cards on their way, the embed is sent at once", async () => {
		let release: () => void = () => undefined;
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		const { delivery, run } = setup({
			maxPending: 1,
			render: () => gate.then(() => CARD),
		});
		expect(
			(await run(command("rank", ID.alpha, undefined, withToken))).type
		).toBe(5);
		expect(
			(await run(command("rank", ID.alpha, undefined, withToken))).type
		).toBe(4);
		release();
		await delivery.drain();
		expect(
			(await run(command("rank", ID.alpha, undefined, withToken))).type
		).toBe(5);
		await delivery.drain();
	});

	test("toWire keeps only what Discord takes", () => {
		expect(
			toWire({
				card: { board: "overall", kind: "leaderboard", rows: [], site: "x" },
				data: { allowed_mentions: { parse: [] }, content: "hi" },
				type: 4,
			})
		).toEqual({
			data: { allowed_mentions: { parse: [] }, content: "hi" },
			type: 4,
		});
		expect(toWire({ type: 1 })).toEqual({ type: 1 });
	});
});
