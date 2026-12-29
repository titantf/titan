// Challenge cards in the game (#111): the events of the in-game browser, the
// `cards` section and the `card:<runId>` counters. The rules live in
// services/challenge-cards. Points count like those of a Campaign contract:
// the same caps, and nothing for play outside a round.
// A card gives no items, credits or XP.
import { ChallengeCardRunModel } from "@hype/db";
import {
	CardsSectionSchema,
	cardsCreate,
	cardsDelete,
	cardsRate,
	cardsStart,
	cardsStop,
} from "@hype/game-contract";

import { createCard, deleteCard, type Id } from "../../challenge-cards/cards";
import { cardError } from "../../challenge-cards/errors";
import {
	completeCard,
	playedCards,
	rateCard,
	startCard,
	stopCard,
} from "../../challenge-cards/play";
import { isNetworkGagged } from "../../chat/network-gags";
import { actor } from "../casino/common";
import {
	type CounterEntryInput,
	type CounterWindow,
	type EventCtx,
	registerCounterPrefix,
	registerEvent,
	registerRevWatch,
	registerSnapshotSection,
	type SectionLoadCtx,
} from "../core/registry";
import { taskLaw } from "./bot-tasks";
import { clampDelta, goalCap } from "./caps";
import { refuseByPlace } from "./place-refusals";

/** A card has no rules besides its objective. */
const lawOf = (code: string) => taskLaw({ filter: { v: 1 } }, code).filter;

export async function loadCardsSection(ctx: SectionLoadCtx) {
	const played = ctx.userId ? await playedCards(ctx.userId) : [];
	return {
		items: played.map(({ card, run }) => ({
			cardId: String(card._id),
			filter: lawOf(card.code),
			goal: card.goal,
			id: String(run._id),
			module: card.code,
			name: card.name,
			progress: Math.floor(run.progress),
		})),
	};
}

/** `card:<runId>` counters of one batch, in the event's transaction. */
export async function applyCardCounters(
	ctx: EventCtx,
	entries: CounterEntryInput[],
	window: CounterWindow
): Promise<{ ignored: string[] }> {
	const { steamId, userId } = actor(ctx);
	const played = await playedCards(userId as Id, ctx.session);
	const byId = new Map(
		played.map((entry, index) => [String(entry.run._id), { ...entry, index }])
	);
	const find = ({ parts }: CounterEntryInput) =>
		parts.length === 1 ? byId.get(parts[0] ?? "") : undefined;
	const { allowed, refused } = await refuseByPlace(
		ctx,
		"cards",
		entries,
		window,
		(entry) => {
			const code = find(entry)?.card.code;
			return code === undefined ? undefined : { code, filter: lawOf(code) };
		}
	);
	const ignored = refused;
	const hot: [string, number][] = [];
	let completed = false;
	for (const entry of allowed) {
		const found = find(entry);
		if (!found) {
			ignored.push(entry.key);
			continue;
		}
		const { card, index, run } = found;
		const delta = clampDelta(
			ctx,
			entry.key,
			entry.delta,
			card.code,
			window,
			goalCap(ctx.server, card.code, card.goal)
		);
		const progress = Math.min(card.goal, Math.floor(run.progress) + delta);
		if (progress < card.goal) {
			// biome-ignore lint/performance/noAwaitInLoops: at most three cards, one transaction
			await ChallengeCardRunModel.updateOne(
				{ _id: run._id, status: "active" },
				{ $set: { progress } },
				{ session: ctx.session }
			);
			hot.push([`cards.items.${index}.progress`, progress]);
		} else if (await completeCard(found, ctx.session, ctx.occurredAt)) {
			completed = true;
			ctx.notice(steamId, "cards.completed", {
				cardId: String(card._id),
				name: card.name,
				runId: String(run._id),
			});
		}
	}
	if (completed) {
		// A completed card leaves the list and the others move up.
		ctx.touch(steamId, "cards");
	} else {
		for (const [path, value] of hot) {
			ctx.hot(steamId, path, value);
		}
	}
	return { ignored };
}

/** Called once by ./index.ts. */
export function registerCards(): void {
	registerEvent(cardsCreate, async (ctx, input) => {
		const { steamId, userId } = actor(ctx);
		// Who may not write in the chat may not write a name either.
		if (await isNetworkGagged(steamId)) {
			throw cardError("notAllowed");
		}
		return await createCard(
			{ name: ctx.profile?.name ?? "", steamId, userId },
			input,
			ctx.session
		);
	});
	registerEvent(cardsStart, async (ctx, { cardId }) => {
		const { steamId, userId } = actor(ctx);
		const card = await startCard(userId, cardId, ctx.session, ctx.occurredAt);
		ctx.touch(steamId, "cards");
		return { cardId, name: card.name };
	});
	registerEvent(cardsStop, async (ctx, { cardId }) => {
		const { steamId, userId } = actor(ctx);
		await stopCard(userId, cardId, ctx.session);
		ctx.touch(steamId, "cards");
		return { cardId };
	});
	registerEvent(cardsRate, async (ctx, { cardId, stars }) => {
		await rateCard(actor(ctx).userId, { cardId, stars }, ctx.session);
		return { cardId, stars };
	});
	registerEvent(cardsDelete, async (ctx, { cardId }) => {
		await deleteCard(actor(ctx).userId, cardId, ctx.session);
		return { cardId };
	});
	registerCounterPrefix("card", applyCardCounters);
	registerSnapshotSection("cards", {
		load: loadCardsSection,
		schema: CardsSectionSchema,
	});
	// Staff removed a card: its runs stop. Progress alone is no reload.
	registerRevWatch({
		collection: "challenge_card_runs",
		fields: ["status", "userId"],
		keyOf: (doc) => (doc.userId ? { userId: String(doc.userId) } : null),
		sections: ["cards"],
	});
}
