// Community events (staff + user-submitted, approved and pending), RSVPs,
// comments, calendar posts and the daily raid.
import { EVENT_FEE_DEFAULT } from "@hype/contracts/event-fee-limits";
import { EventModel } from "@hype/db";

import { daysFromNow, type Seeder } from "../context";
import { demoBanner, demoCdn } from "../data";

const EVENTS: [string, number, number, string, string[], boolean][] = [
	// title, startInDays, durationHours, author, tags, staff
	["Titanium Tank Raid Night", 1, 3, "u02", ["Raid", "MvM"], true],
	["Dodgeball Tournament", 3, 4, "u01", ["Dodgeball", "Tournament"], true],
	["Halloween Costume Contest", 6, 2, "u02", ["Halloween"], true],
	["Newbie Training Session", 2, 2, "u06", ["Training"], false],
	["Trading Meetup", 9, 2, "u15", ["Trading"], false],
	["Mannslaughter Speedrun", -3, 2, "u01", ["MvM", "Speedrun"], true],
	["Weekly Community MvM", -10, 3, "u02", ["MvM", "Weekly"], true],
];

export async function seedEvents(s: Seeder): Promise<void> {
	const admin = s.user("u01");
	for (const [
		i,
		[title, start, hours, author, tags, staff],
	] of EVENTS.entries()) {
		const startAt = daysFromNow(start);
		startAt.setUTCHours(19, 0, 0, 0);
		const endAt = new Date(startAt.getTime() + hours * 3_600_000);
		await s.attempt(s.user(author), "POST", "/events", {
			banner: demoCdn(demoBanner(i)),
			boosts: staff ? [{ icon: "zap", text: "2x XP" }] : [],
			canRegister: true,
			description: `Join us for **${title}**!\n\n- Starts at 19:00 UTC\n- Voice optional\n- Prizes for the top 3`,
			endAt: endAt.toISOString(),
			// Players pay for an event and send the price they saw (#396).
			gems: staff ? undefined : EVENT_FEE_DEFAULT,
			link: "",
			repeatEnd: i === 6 ? daysFromNow(60).toISOString() : null,
			repeatInterval: i === 6 ? "week" : "none",
			serverIp: "sg1.demo.titan.tf:27015",
			startAt: startAt.toISOString(),
			tags,
			title,
		});
	}
	const events = await EventModel.find({}).lean();
	const byTitle = (t: string) =>
		events.find((e) => (e as { title?: string }).title === t);
	// Approve one user event; the other stays pending.
	const newbie = byTitle("Newbie Training Session");
	if (newbie) {
		await s.attempt(admin, "POST", `/events/${newbie._id}/approve`);
	}
	const publicEvents = await EventModel.find({ pending: false }).lean();
	for (const [i, event] of publicEvents.entries()) {
		// An event that is over takes no answers.
		const over = (event.endAt ?? event.startAt) <= new Date();
		const guests = over ? [] : s.players.slice(i * 3, i * 3 + 8);
		for (const [n, u] of guests.entries()) {
			await s.attempt(u, "PUT", `/events/${event._id}/rsvp`, {
				response: (["yes", "yes", "maybe", "no"] as const)[n % 4],
			});
		}
		for (const [n, u] of s.players.slice(i * 2, i * 2 + 2).entries()) {
			await s.attempt(u, "POST", `/social/pages/event/${event._id}/comments`, {
				content: n === 0 ? "Count me in!" : "What time is that in EU?",
			});
		}
		await s.request(null, "POST", `/events/${event._id}/view`);
	}

	// Calendar posts.
	for (const [i, [title, content]] of [
		[
			"October schedule",
			"## October\n\n- Raid nights every Friday\n- Halloween event from the 20th",
		],
		["Server maintenance window", "All servers restart Sunday 04:00 UTC."],
		["Holiday plans", "Winter event preview coming soon."],
	].entries()) {
		await s.attempt(admin, "POST", "/events/calendar", {
			banner: demoCdn(demoBanner(i + 2)),
			content,
			pinned: i === 0,
			title,
			visible: true,
		});
	}
	await s.runJob("daily-raid");
}
