// /events: the events running now and the next ones in the coming two weeks,
// from the events page of the website.
import type { EventsView } from "../backend-world";
import type { PanelRow } from "../cards/panel";
import type { Command, CommandContext } from "../context";
import { escapeText } from "../interaction";
import { cleanText, discordTime, num, utcTime } from "../text";
import { panelReply } from "./panel-reply";

type Event = EventsView["events"][number];

function when(e: Event): string {
	if (e.live && e.allDay) {
		return "Live all day";
	}
	if (e.live) {
		return e.endAt ? `Live until ${utcTime(e.endAt)}` : "Live now";
	}
	return `Starts ${utcTime(e.startAt, e.allDay)}`;
}

/**
 * The same times as Discord timestamps, in each reader's own zone (#960):
 * "**Winter LAN** · live until <t:…:f>", at most three events.
 */
function localTimes(events: Event[]): string {
	return events
		.slice(0, 3)
		.map((e) => {
			// A whole-day event shows its date, not a moment.
			const at = (iso: string) =>
				e.allDay ? utcTime(iso, true) : discordTime(iso);
			const name = `**${escapeText(cleanText(e.title, 60))}**`;
			if (e.live && e.allDay) {
				return `${name} · live all day`;
			}
			if (e.live) {
				return e.endAt
					? `${name} · live until ${discordTime(e.endAt)}`
					: `${name} · live now`;
			}
			return `${name} · starts ${at(e.startAt)} (${discordTime(e.startAt, "R")})`;
		})
		.join("\n");
}

const row = (e: Event): PanelRow => ({
	note: when(e),
	sentence: true,
	text: e.title,
	values: [`${num(e.going)} going`],
});

export const eventsCommand =
	(ctx: CommandContext): Command =>
	async () => {
		const { events } = await ctx.backend.events();
		const live = events.filter((e) => e.live).length;
		return panelReply(ctx, {
			blocks: [
				events.length
					? { rows: events.map(row), type: "rows" }
					: {
							text: "No events in the next two weeks. Plan one on the website.",
							type: "text",
						},
			],
			buttons: [
				["Events", "/events"],
				...events.slice(0, 2).map((e): [string, string] => [
					// Discord refuses the whole reply over a button without a label.
					cleanText(e.title, 40) || "Event",
					`/events/${encodeURIComponent(e.id)}`,
				]),
			],
			content: localTimes(events),
			name: "events",
			right: live ? `${num(live)} live` : null,
			title: "Events",
		});
	};
