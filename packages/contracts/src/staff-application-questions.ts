// Staff application questions, one list per position. The web form renders
// them and the server validates them and writes the ticket from them, so a
// question changes in one place.
import type { StaffPosition } from "./staff-applications";

export type QuestionKind = "line" | "text" | "date" | "email" | "url";

export interface Question {
	key: string;
	kind: QuestionKind;
	label: string;
	/** Max length (line: 300, text: 8000 when unset). */
	max?: number;
	optional?: boolean;
	placeholder?: string;
}

export interface QuestionSection {
	/** Rendered after the questions: English slider and availability times. */
	extras?: "availability";
	questions: readonly Question[];
	title: string;
}

const GENERAL: QuestionSection = {
	questions: [
		{ key: "nickname", kind: "line", label: "Nickname", max: 100 },
		{
			key: "steamProfile",
			kind: "url",
			label: "Steam profile",
			placeholder: "https://steamcommunity.com/profiles/7656119…",
		},
		{
			key: "secondaryAccounts",
			kind: "text",
			label: "Alternate accounts (leave empty if none)",
			max: 2000,
			optional: true,
			placeholder: "One Steam profile link per line",
		},
		{ key: "discordTag", kind: "line", label: "Discord tag", max: 100 },
		{ key: "email", kind: "email", label: "Email address" },
		{ key: "dob", kind: "date", label: "Date of birth" },
		{ key: "country", kind: "line", label: "Country of residence", max: 100 },
		{
			key: "frequentServers",
			kind: "line",
			label: "Frequent servers",
			placeholder: "Deathrun, Mann vs Machine",
		},
		{
			key: "preferredRegion",
			kind: "line",
			label: "Preferred region",
			max: 100,
			placeholder: "Asia, Europe",
		},
		{
			key: "latency",
			kind: "line",
			label: "Latency range",
			max: 50,
			placeholder: "50-80",
		},
	],
	title: "General",
};

const MOTIVE: Question[] = [
	{ key: "why", kind: "text", label: "Why titan.tf?" },
	{
		key: "reason",
		kind: "text",
		label: "What is the leading reason that you are applying?",
	},
];

const HOURS: Question = {
	key: "moderatingHours",
	kind: "line",
	label: "How many hours will you give to the role each week?",
	max: 50,
	placeholder: "10",
};

const PERSONALITY: QuestionSection = {
	questions: [
		{ key: "anger", kind: "text", label: "How do you cope with anger?" },
		{ key: "stress", kind: "text", label: "How do you cope with stress?" },
		{
			key: "contributeServer",
			kind: "text",
			label: "How can you make the servers better by joining the staff team?",
		},
		{
			key: "threat",
			kind: "text",
			label:
				"A player is threatening other players with a rule that does not exist. How do you handle the situation?",
		},
		{
			key: "exploit",
			kind: "text",
			label:
				"A player is exploiting and makes the game unfair for everyone else. How do you deal with this?",
		},
		{
			key: "offensive",
			kind: "text",
			label:
				"A player made an offensive remark towards someone, and the victim is upset. How do you deal with this?",
		},
		{
			key: "advertise",
			kind: "text",
			label:
				"A player is advertising other communities or organizations. How do you deal with this?",
		},
		{
			key: "newPlayer",
			kind: "text",
			label:
				"A new player doesn't know the server and asks for help. How do you help them?",
		},
		{
			key: "abuse",
			kind: "text",
			label:
				"Another staff member is abusing their powers and asks you to keep quiet and join in. What do you do?",
		},
		{
			key: "confidence",
			kind: "text",
			label: "How confident are you in getting this application accepted?",
		},
	],
	title: "Personality",
};

const OTHERS: QuestionSection = {
	questions: [
		{
			key: "contributeEvents",
			kind: "text",
			label: "How will you contribute ideas to future events?",
		},
		{
			key: "additional",
			kind: "text",
			label:
				"Anything else that may help your application (leave empty if none)",
			max: 10_000,
			optional: true,
		},
	],
	title: "Others",
};

const MODERATOR_ADVANCED: QuestionSection = {
	extras: "availability",
	questions: [
		...MOTIVE,
		{
			key: "priorExperience",
			kind: "line",
			label: "Do you have any prior experience in moderating servers?",
			placeholder: "Yes / No",
		},
		{
			key: "commands",
			kind: "line",
			label: "Are you familiar with moderation commands?",
			placeholder: "Yes / No",
		},
		{
			key: "ban",
			kind: "line",
			label:
				'Write the command to ban player "Thor" with the Steam ID "STEAM_THOR777"',
		},
		HOURS,
	],
	title: "Advanced",
};

const ADMIN_ADVANCED: QuestionSection = {
	extras: "availability",
	questions: [
		...MOTIVE,
		{
			key: "modSince",
			kind: "line",
			label: "How long have you been a Titan moderator?",
			max: 100,
			placeholder: "Since March 2026",
		},
		{
			key: "whyAdmin",
			kind: "text",
			label:
				"Which admin tool do you need most, and what would you do with it that you can't do as a moderator?",
		},
		{
			key: "rcon",
			kind: "line",
			label:
				'Write the RCON command that changes a server\'s map to "pl_upward"',
		},
		{
			key: "crash",
			kind: "text",
			label:
				"A server keeps crashing during peak hours. What do you check, and who do you tell?",
		},
		{
			key: "orders",
			kind: "text",
			label:
				"A player says an order never arrived and asks for a refund. What do you check before you deliver, fail or refund it?",
		},
		{
			key: "alerts",
			kind: "text",
			label:
				"A moderator asks you to put up a site alert for their event. When do you say yes, and when do you say no?",
		},
		HOURS,
	],
	title: "Advanced",
};

/**
 * Hero. Legacy apply.php had the Hero panel (its description is in
 * apps/web/src/components/apply/staff-roles.ts) but never a Hero form, so the
 * questions are the moderator ones that fit a role that does not moderate,
 * plus one for each part of the description: reporting what you find, and
 * having a say in what comes next. No moderation, availability or scenario
 * questions.
 */
const HERO_COMMUNITY: QuestionSection = {
	questions: [
		...MOTIVE,
		{
			key: "reporting",
			kind: "text",
			label:
				"When you find a bug or an exploit, or see a player breaking the rules, what do you do?",
		},
		{
			key: "ideas",
			kind: "text",
			label:
				"Heroes have a say in what comes next. What would you change or add on titan.tf first?",
		},
	],
	title: "Community",
};

export const APPLICATION_QUESTIONS: Record<
	StaffPosition,
	readonly QuestionSection[]
> = {
	admin: [GENERAL, ADMIN_ADVANCED, PERSONALITY, OTHERS],
	hero: [GENERAL, HERO_COMMUNITY, OTHERS],
	moderator: [GENERAL, MODERATOR_ADVANCED, PERSONALITY, OTHERS],
};

/** True when the form asks for English and weekday/weekend availability. */
export const asksAvailability = (position: StaffPosition): boolean =>
	APPLICATION_QUESTIONS[position].some((s) => s.extras === "availability");

/**
 * Checkboxes the applicant must tick (all of them) before submitting. Who may
 * apply at all (admin: moderators only; moderator and Hero: not staff) is
 * checked by the server.
 */
export const APPLICATION_REQUIREMENTS: Record<
	StaffPosition,
	readonly (readonly [key: string, label: string])[]
> = {
	admin: [
		["moderator", "I am a Titan moderator in good standing"],
		[
			"tools",
			"I use the in-game admin menu and the website ban tools every week",
		],
		[
			"logged",
			"I understand every admin action is logged and reviewed, and misuse means losing the role",
		],
		["existing", "I do not hold an admin role or higher in another community"],
	],
	hero: [
		[
			"reports",
			"I report players, bugs and exploits as soon as I find them, and I never abuse them",
		],
	],
	moderator: [
		[
			"joined",
			"I have joined both the public Steam group and public Discord server",
		],
		[
			"reputation",
			"I am not marked on SteamRep nor permanently trade banned on Steam",
		],
		[
			"active",
			"I am active on both the forums and servers and I have at least 100 hours of playtime",
		],
		[
			"existing",
			"I currently do not hold any moderating position or higher in another community",
		],
	],
};

/** Every question of a position, flattened. */
export const questionsOf = (position: StaffPosition): Question[] =>
	APPLICATION_QUESTIONS[position].flatMap((s) => [...s.questions]);
