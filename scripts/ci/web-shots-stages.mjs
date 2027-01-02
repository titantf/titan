// How far everybody is in the sets steps-none, steps-part and steps-done
// (web-shots-steppers.mjs) on the pages made on the server (#7003): the
// battle pass, the community goals and the daily tasks. The live page's own
// numbers are changed in the page itself.
import { signedInPage } from "./web-shots-signed-in.mjs";

const PAGE = "/dailies";
const CALLBACK = `\\"callbackURL\\":\\"${PAGE}\\"`;

/** Percent of a goal, tier of 50, days of a streak and hours of play. */
const AT = {
	done: { day: 7, hours: 52, percent: 100, tier: 50, xp: "null" },
	none: {
		day: 0,
		hours: 0,
		percent: 0,
		tier: 0,
		xp: '{\\"have\\":0,\\"need\\":500}',
	},
	part: {
		day: 3,
		hours: 16.5,
		percent: 50,
		tier: 12,
		xp: '{\\"have\\":320,\\"need\\":500}',
	},
};

const PASS = /(\\"reached\\":)null(,\\"started\\":true,\\"xp\\":)null/;
const WEEK =
	/(\\"goal\\":)(\d+)(,\\"id\\":\\"[0-9a-f]{24}\\",\\"overtime\\":null,\\"participants\\":\d+,\\"percent\\":)[\d.]+(,\\"progress\\":)\d+/;
const MILESTONE = /(\\"percent\\":)(\d+)(,\\"reached\\":)(?:true|false)/g;
const SEASON = /(\\"percent\\":)[\d.]+(,\\"season\\":)/;
const TRACK = /(\\"current\\":)\d+(,\\"goal\\":)(\d+)/g;

const goalsAt = (percent) => (html) => {
	const of = (goal) => Math.floor((Number(goal) * percent) / 100);
	return html
		.replace(
			WEEK,
			(_, a, goal, b, c) => `${a}${goal}${b}${percent}${c}${of(goal)}`
		)
		.replaceAll(
			MILESTONE,
			(_, a, at, b) => `${a}${at}${b}${Number(at) <= percent}`
		)
		.replace(SEASON, `$1${percent}$2`)
		.replaceAll(TRACK, (_, a, b, goal) => `${a}${of(goal)}${b}${goal}`);
};

const WEEKLY = [
	[10, "Epic Chest", "Epic"],
	[25, "Legendary Chest", "Legendary"],
	[50, "Legendary Chest", "Legendary"],
];

function dailiesAt(state) {
	const { day, hours } = AT[state];
	const doneToday = state === "done";
	return {
		battleStreak: {
			activeMinutes: doneToday ? 20 : day * 4,
			days: day,
			doneToday,
			gems: Math.min(day + 1, 7) * 5,
			kills: doneToday ? 10 : day * 2,
			maxGems: 35,
			minKills: 10,
			minMinutes: 20,
		},
		gems: 0,
		streak: {
			day: Math.min(day + 1, 7),
			maxDay: 7,
			pearls: [1, 2, 3, 4, 5, 6, 7].map((number) => ({
				day: number,
				done: number <= day,
				gems: number * 10,
				...(number === 7
					? { chest: { name: "Uncommon Chest", quality: "Uncommon" } }
					: {}),
			})),
		},
		tasks: [],
		weekly: WEEKLY.map(([need, name, quality]) => ({
			claimable: false,
			claimed: hours >= need,
			hours: need,
			items: [{ name, qty: 1, quality }],
			key: `h${need}`,
			reward: name,
		})),
		weeklyHours: hours,
	};
}

const dailiesPage = (state) => async (html) =>
	(await signedInPage(PAGE, "Dailies")(html)).replace(
		CALLBACK,
		`${CALLBACK},\\"initial\\":${JSON.stringify(dailiesAt(state)).replaceAll('"', '\\"')}`
	);

export const stages = (state) => ({
	pages: [
		(html) => html.replace(PASS, `$1${AT[state].tier}$2${AT[state].xp}`),
		goalsAt(AT[state].percent),
		dailiesPage(state),
	],
	reads: { "/api/progression/dailies": () => dailiesAt(state) },
});
