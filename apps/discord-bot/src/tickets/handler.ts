// /bug and /ticket: a form in Discord that opens a ticket on the website.
//
// The command checks that the caller has a linked account and answers with the
// form (modal.ts). Sending the form is an interaction of its own: the bot
// answers "thinking" at once, the backend opens the ticket and copies the
// files from Discord (which can take longer than the 3 s Discord gives), and
// the private reply then says the ticket's number, or what went wrong, with
// the player's text to copy. What people write is never logged.
import type { Command, CommandContext } from "../context";
import {
	escapeName,
	type Interaction,
	type InteractionHandler,
	type InteractionResponse,
	InteractionType,
	invoker,
	linkButton,
	notice,
	ResponseType,
	reply,
} from "../interaction";
import type { Log } from "../server";
import {
	canDefer,
	type Deferrable,
	editReply,
	pendingJobs,
	type WebhookDeps,
} from "../webhook";
import type {
	TicketAnswer,
	TicketBackend,
	TicketInput,
	TicketKind,
} from "./backend";
import { formKind, readForm, ticketForm } from "./modal";

/** The backend may fetch three files before it answers. */
export const TICKET_TIMEOUT_MS = 60_000;
const MAX_PENDING = 20;

const NOT_LINKED =
	"Tickets go to your account on the site, and your Discord is not linked to one yet.";
const NAMES: Record<TicketKind, string> = {
	bug: "Bug report",
	ticket: "Ticket",
};
const SKIPPED: Record<TicketAnswer["skipped"][number]["reason"], string> = {
	download: "could not be fetched from Discord",
	size: "is larger than 10 MB",
	type: "is not a picture, video or text log",
};

/**
 * `response` with what the player wrote: Discord throws a sent form away, so
 * without it a text that opened no ticket is gone.
 */
const withText = (
	response: InteractionResponse,
	{ details, message, subject }: TicketInput
): InteractionResponse => ({
	...response,
	data: {
		...response.data,
		embeds: [
			{ description: message, title: subject ?? "What you wrote" },
			...(details ? [{ description: details }] : []),
		],
	},
});

/** The command itself: the form, or how to link an account first. */
export const ticketCommand =
	(
		{ backend, notLinked }: Pick<CommandContext, "backend" | "notLinked">,
		kind: TicketKind
	): Command =>
	async (i) => {
		const me = invoker(i);
		if (!me) {
			return notice("Could not read your Discord account.");
		}
		const found = await backend.linked(me.id, true);
		return found.status === "ok" ? ticketForm(kind) : notLinked(NOT_LINKED);
	};

export interface TicketFormsDeps extends WebhookDeps {
	backend: TicketBackend;
	context: Pick<CommandContext, "notLinked" | "site">;
	log: Log;
	maxPending?: number;
}

export interface TicketForms {
	/** Waits for tickets still being opened, then points to the site instead. */
	drain: (settleMs?: number) => Promise<void>;
	/** The interaction handler, taking the sent forms itself. */
	wrap: (inner: InteractionHandler) => InteractionHandler;
}

export function createTicketForms(deps: TicketFormsDeps): TicketForms {
	const { backend, context, log } = deps;
	const jobs = pendingJobs();

	const outcome = (
		kind: TicketKind,
		{ skipped, status, ticket }: TicketAnswer
	): InteractionResponse => {
		if (status === "not_linked") {
			return context.notLinked(NOT_LINKED);
		}
		if (status === "banned") {
			return notice(
				`Your Titan account is banned, so nothing was sent. You can see the ban and appeal it at ${context.site("/banned")}.`
			);
		}
		if (status === "rate_limited" || !ticket) {
			return notice(
				"You opened several tickets in a short time. Try again in ten minutes."
			);
		}
		const left = skipped.map(
			(file) => `\n- ${escapeName(file.name)} ${SKIPPED[file.reason]}`
		);
		return reply(
			{
				components: [linkButton("Open the ticket", ticket.url)],
				content: `${NAMES[kind]} **#${ticket.number}** is open. Staff answer on the ticket's page.${
					left.length > 0 ? `\nNot attached:${left.join("")}` : ""
				}`,
			},
			true
		);
	};

	/** For a ticket that may or may not be open: where to look. */
	const checkTheSite = (what: string): InteractionResponse =>
		reply(
			{
				components: [linkButton("My tickets", context.site("/tickets"))],
				content: `${what} Check your tickets on the site before you send it again.`,
			},
			true
		);

	async function answer(
		i: Deferrable,
		kind: TicketKind,
		{ data }: InteractionResponse
	): Promise<void> {
		try {
			await editReply(
				i,
				() => ({
					allowed_mentions: { parse: [] },
					components: data?.components ?? [],
					content: data?.content ?? "",
					embeds: data?.embeds ?? [],
				}),
				deps
			);
		} catch (err) {
			log("error", "ticket reply not sent", {
				error: err instanceof Error ? err.message : "error",
				kind,
			});
		}
	}

	async function open(i: Deferrable, discordId: string, input: TicketInput) {
		let response: InteractionResponse;
		try {
			const result = await backend.openTicket(discordId, input);
			log("info", "ticket form", {
				files: input.files.length - result.skipped.length,
				kind: input.kind,
				status: result.status,
			});
			const said = outcome(input.kind, result);
			response = result.ticket ? said : withText(said, input);
		} catch (err) {
			log("error", "ticket not opened", {
				error: err instanceof Error ? err.message : "error",
				kind: input.kind,
			});
			response = withText(checkTheSite("Something went wrong."), input);
		}
		await answer(i, input.kind, response);
	}

	function submit(i: Interaction): InteractionResponse {
		const kind = formKind(i);
		const me = invoker(i);
		const input = kind && readForm(i, kind);
		if (!(input && me && canDefer(i))) {
			return notice("This form could not be read. Run the command again.");
		}
		if (!input.message) {
			return notice("The message was empty, so nothing was sent.");
		}
		if (jobs.size >= (deps.maxPending ?? MAX_PENDING)) {
			return withText(
				notice("Too many tickets at once. Try again in a minute."),
				input
			);
		}
		jobs.add(open(i, me.id, input), () =>
			answer(
				i,
				input.kind,
				withText(checkTheSite("The bot is restarting."), input)
			)
		);
		return {
			data: reply({}, true).data,
			type: ResponseType.DeferredChannelMessage,
		};
	}

	return {
		drain: jobs.drain,
		wrap: (inner) => async (i, onError) =>
			i.type === InteractionType.ModalSubmit
				? submit(i)
				: await inner(i, onError),
	};
}
