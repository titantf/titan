// /bug and /ticket: the form, what a sent form opens, and the private reply.
import { describe, expect, test } from "bun:test";

import { commandContext } from "../src/context";
import {
	type Interaction,
	InteractionType,
	interactionSchema,
	ResponseType,
} from "../src/interaction";
import type { TicketAnswer, TicketInput } from "../src/tickets/backend";
import { createTicketForms, ticketCommand } from "../src/tickets/handler";
import { command, fakeBackend, ID, interactionId } from "./fixtures";

const SITE = "https://hype.example.com";
const CDN = "https://cdn.discordapp.com/ephemeral-attachments/1/2/shot.png";
const opened: TicketAnswer = {
	skipped: [],
	status: "opened",
	ticket: { number: 41, url: `${SITE}/tickets/41` },
};

const context = () =>
	commandContext({
		backend: fakeBackend().backend,
		color: 0,
		siteName: "Hype",
		siteUrl: SITE,
	});

/** A sent form as Discord posts it. */
const form = (
	kind: string,
	values: Record<string, string>,
	over: Record<string, unknown> = {}
): Interaction =>
	interactionSchema.parse({
		application_id: "400000000000000001",
		data: {
			components: [
				...Object.entries(values).map(([custom_id, value]) => ({
					component: { custom_id, type: 4, value },
					type: 18,
				})),
				{
					component: { custom_id: "files", type: 19, values: ["7"] },
					type: 18,
				},
			],
			custom_id: `ticket:${kind}`,
			resolved: {
				attachments: {
					"7": {
						content_type: "image/png",
						filename: "shot.png",
						id: "7",
						size: 1234,
						url: CDN,
					},
				},
			},
		},
		id: interactionId(),
		member: { user: { id: ID.alpha } },
		token: "interaction-token-123456",
		type: InteractionType.ModalSubmit,
		...over,
	});

function setup(
	answer: TicketAnswer | Error | Promise<TicketAnswer>,
	maxPending?: number
) {
	const asked: { discordId: string; input: TicketInput }[] = [];
	const edits: { body: Record<string, unknown>; url: string }[] = [];
	const logs: string[] = [];
	const forms = createTicketForms({
		backend: {
			openTicket: (discordId, input) => {
				asked.push({ discordId, input });
				return answer instanceof Error
					? Promise.reject(answer)
					: Promise.resolve(answer);
			},
		},
		context: context(),
		fetch: ((url: string, init?: RequestInit) => {
			edits.push({ body: JSON.parse(String(init?.body)), url });
			return Promise.resolve(Response.json({}));
		}) as unknown as typeof fetch,
		log: (_level, msg, fields) => logs.push(JSON.stringify({ msg, ...fields })),
		maxPending,
	});
	const handle = forms.wrap(() => Promise.reject(new Error("not a form")));
	return { asked, edits, forms, handle, logs };
}

describe("/bug and /ticket", () => {
	test("open the form for a linked account", async () => {
		const answer = await ticketCommand(
			context(),
			"bug"
		)(interactionSchema.parse(command("bug", ID.alpha)));
		expect(answer.type).toBe(ResponseType.Modal);
		expect(answer.data?.custom_id).toBe("ticket:bug");
		expect(answer.data?.components).toHaveLength(3);
	});

	test("say how to link first when the account is not linked", async () => {
		const answer = await ticketCommand(
			context(),
			"ticket"
		)(interactionSchema.parse(command("ticket", ID.nobody)));
		expect(answer.type).toBe(ResponseType.ChannelMessage);
		expect(answer.data?.flags).toBe(64);
		expect(answer.data?.content).toContain("Settings > Connections");
	});
});

describe("a sent form", () => {
	test("answers at once, opens the ticket with its file and then shows the number", async () => {
		const { asked, edits, forms, handle, logs } = setup(opened);
		const first = await handle(
			form("ticket", { message: " My item is gone ", subject: "Backpack" })
		);
		expect(first.type).toBe(ResponseType.DeferredChannelMessage);
		expect(first.data?.flags).toBe(64);
		await forms.drain();
		expect(asked).toEqual([
			{
				discordId: ID.alpha,
				input: {
					files: [{ name: "shot.png", size: 1234, url: CDN }],
					kind: "ticket",
					message: "My item is gone",
					subject: "Backpack",
				},
			},
		]);
		expect(edits).toHaveLength(1);
		expect(edits[0]?.body.content).toContain("Ticket **#41** is open");
		expect(JSON.stringify(edits[0]?.body)).toContain(`${SITE}/tickets/41`);
		const all = logs.join("\n");
		for (const secret of ["My item", ID.alpha, "interaction-token"]) {
			expect(all).not.toContain(secret);
		}
	});

	test("names the files that were left out", async () => {
		const { edits, forms, handle } = setup({
			...opened,
			skipped: [{ name: "run.exe", reason: "type" }],
		});
		await handle(form("bug", { details: "", message: "Broken" }));
		await forms.drain();
		expect(edits[0]?.body.content).toContain("Bug report **#41** is open");
		expect(edits[0]?.body.content).toContain("Not attached:");
	});

	test("says so when the account is not linked or banned, the limit is reached or the backend is down", async () => {
		for (const [answer, words] of [
			[{ skipped: [], status: "not_linked", ticket: null }, "To link it"],
			[{ skipped: [], status: "rate_limited", ticket: null }, "ten minutes"],
			[
				{ skipped: [], status: "banned", ticket: null },
				`appeal it at ${SITE}/banned`,
			],
			[new Error("backend timed out"), "Something went wrong"],
		] as const) {
			const { edits, forms, handle } = setup(
				answer as unknown as TicketAnswer | Error
			);
			// biome-ignore lint/performance/noAwaitInLoops: one case after the other
			await handle(form("bug", { message: "Broken" }));
			await forms.drain();
			expect(edits[0]?.body.content).toContain(words);
		}
	});

	test("a bot that stops before the ticket is open points to the site, not to an endless wait", async () => {
		const { edits, forms, handle } = setup(
			new Promise<TicketAnswer>(() => undefined)
		);
		await handle(form("bug", { message: "Broken" }));
		await forms.drain(10);
		expect(edits).toHaveLength(1);
		expect(edits[0]?.body.content).toBe(
			"The bot is restarting. Check your tickets on the site before you send it again."
		);
		expect(JSON.stringify(edits[0]?.body.components)).toContain(
			`${SITE}/tickets"`
		);
	});

	test("a text that opened no ticket is given back", async () => {
		const sent = () =>
			form("ticket", { message: "My item is gone", subject: "Backpack" });
		const text = [{ description: "My item is gone", title: "Backpack" }];
		for (const answer of [
			{ skipped: [], status: "rate_limited", ticket: null },
			{ skipped: [], status: "banned", ticket: null },
			{ skipped: [], status: "not_linked", ticket: null },
			new Error("backend timed out"),
			new Promise<TicketAnswer>(() => undefined),
		] satisfies Parameters<typeof setup>[0][]) {
			const { edits, forms, handle, logs } = setup(answer);
			// biome-ignore lint/performance/noAwaitInLoops: one case after the other
			await handle(sent());
			await forms.drain(10);
			expect(edits[0]?.body.embeds).toEqual(text);
			expect(logs.join("\n")).not.toContain("My item");
		}
		const busy = await setup(opened, 0).handle(sent());
		expect(busy.data?.content).toContain("Too many tickets");
		expect(busy.data?.embeds).toEqual(text);
	});

	test("the steps of a bug report come back too, an open ticket needs no copy", async () => {
		const sent = () =>
			form("bug", { details: "On the map", message: "Broken" });
		const lost = setup(new Error("backend timed out"));
		await lost.handle(sent());
		await lost.forms.drain();
		expect(lost.edits[0]?.body.embeds).toEqual([
			{ description: "Broken", title: "What you wrote" },
			{ description: "On the map" },
		]);
		const fine = setup(opened);
		await fine.handle(sent());
		await fine.forms.drain();
		expect(fine.edits[0]?.body.embeds).toEqual([]);
	});

	test("an empty, foreign or unreadable form opens nothing", async () => {
		const { asked, handle } = setup(opened);
		for (const sent of [
			form("bug", { message: "   " }),
			form("other", { message: "x" }),
			form("bug", { message: "x" }, { token: null }),
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one case after the other
			const answer = await handle(sent);
			expect(answer.type).toBe(ResponseType.ChannelMessage);
			expect(answer.data?.flags).toBe(64);
		}
		expect(asked).toEqual([]);
	});
});
