// Legacy LAW parameters → `LawFilter`: the backfill and the content imports
// read `*_module_parameters`, `*_module_map` and `*_module_gamemode` through
// `parseLegacyLawParameters`, and `legacyBehaviourChanges` lists the tokens
// whose meaning changed at the cutover. The token grammar is in
// ./legacy-tokens.
import type { z } from "zod";
import { addToAnyNone, appendTo, withAppended } from "./filter-append";
import type {
	LawCountsSchema,
	LawFilter,
	LawPlayerFilter,
	LawTargetFilter,
	MapRule,
} from "./filter-schema";
import { LawFilterSchema } from "./filter-schema";
import {
	numberArg,
	parseCompare,
	parseMatchMarkers,
	stripSideSuffixes,
} from "./legacy-tokens";
import type { TfClass, TfTeam } from "./vocabulary";
import { TF_CLASSES } from "./vocabulary";

const COUNT_KEYS: Record<string, keyof z.infer<typeof LawCountsSchema>> = {
	bluealive: "blueAlive",
	bluetotal: "blue",
	enemyteamalive: "enemyTeamAlive",
	enemyteamcount: "enemyTeam",
	redalive: "redAlive",
	redtotal: "red",
	teamalive: "teamAlive",
	teamcount: "team",
	total: "total",
	totalalive: "totalAlive",
};

const TEAM_TOKENS: Record<string, TfTeam> = {
	blue: "blue",
	red: "red",
	spec: "spectator",
};

function parseMapRule(raw: string): { not: boolean; rule: MapRule } | null {
	let token = raw.trim();
	if (!token) {
		return null;
	}
	const not = token.includes("!NOT");
	token = token.replaceAll("!NOT", "");
	let wave: number | undefined;
	const waveAt = token.indexOf(";wave");
	if (waveAt !== -1) {
		wave = Number(token.slice(waveAt + 5));
		token = token.slice(0, waveAt);
	}
	const { caseSensitive, match, text: pattern } = parseMatchMarkers(token);
	if (!pattern) {
		return null;
	}
	return {
		not,
		rule: {
			caseSensitive,
			match,
			pattern,
			...(wave !== undefined && Number.isInteger(wave) ? { wave } : {}),
		},
	};
}

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

interface ParseState {
	filter: Mutable<LawFilter>;
	self: Mutable<LawPlayerFilter>;
	target: Mutable<LawTargetFilter>;
	unknown: string[];
}

const SIDE_TOKEN_RE = /^(?<word>\w+)!(?<who>SELF|ENEMY)$/u;

function parseClassOrTeam(token: string, state: ParseState): boolean {
	const match = SIDE_TOKEN_RE.exec(token);
	if (!match) {
		return false;
	}
	const [, word = "", who] = match;
	const side = who === "SELF" ? state.self : state.target;
	if ((TF_CLASSES as readonly string[]).includes(word)) {
		side.classes = appendTo(side.classes, word as TfClass);
		return true;
	}
	const team = TEAM_TOKENS[word];
	if (team) {
		side.teams = appendTo(side.teams, team);
		return true;
	}
	if (who === "ENEMY") {
		switch (word) {
			case "alive":
			case "dead":
				state.target.state = word;
				return true;
			case "self":
				state.target.self = true;
				return true;
			case "sameteam":
				state.target.sameTeam = true;
				return true;
			case "robot":
			case "human":
				state.target.kind = word;
				return true;
			default:
				return false;
		}
	}
	return false;
}

interface ArgContext {
	args: string[];
	not: boolean;
	side: ParseState["self"];
	state: ParseState;
}

type ArgParser = (ctx: ArgContext) => boolean;

const parseIdArg = (ctx: ArgContext): number | null => {
	const id = Number(stripSideSuffixes(ctx.args[0]));
	return Number.isInteger(id) ? id : null;
};

/** `<head>;<id>`: the id joins a filter-wide any/none set (`!NOT` = none). */
const filterIdSet =
	(field: "damageTypes" | "killTypes"): ArgParser =>
	(ctx) => {
		const id = parseIdArg(ctx);
		if (id === null) {
			return false;
		}
		ctx.state.filter[field] = addToAnyNone(
			ctx.state.filter[field],
			id,
			ctx.not
		);
		return true;
	};

/** `onelife;<max>` / `oneround;<max>`. */
const streak =
	(kind: "onelife" | "oneround"): ArgParser =>
	(ctx) => {
		ctx.state.filter.streak = { kind, max: numberArg(ctx.args[0]) };
		return true;
	};

/** `timer;<count>;<seconds>` / `stimer;<count>;<seconds>`. */
const countWindow =
	(field: "startTimer" | "timer"): ArgParser =>
	(ctx) => {
		ctx.state.filter[field] = {
			count: numberArg(ctx.args[0]),
			seconds: numberArg(ctx.args[1]),
		};
		return true;
	};

const ARG_PARSERS: Record<string, ArgParser> = {
	cond: (ctx) => {
		const id = parseIdArg(ctx);
		if (id === null) {
			return false;
		}
		ctx.side.conditions = withAppended(
			ctx.side.conditions,
			ctx.not ? "none" : "all",
			id
		);
		return true;
	},
	damagetype: filterIdSet("damageTypes"),
	dist: (ctx) => {
		const cmp = parseCompare(ctx.args[0], ctx.args[1]);
		if (!cmp) {
			return false;
		}
		ctx.state.target.distance = cmp;
		return true;
	},
	killtype: filterIdSet("killTypes"),
	name: (ctx) => {
		const { caseSensitive, match, text } = parseMatchMarkers(ctx.args[0] ?? "");
		ctx.state.target.name = { caseSensitive, match, value: text };
		return true;
	},
	onelife: streak("onelife"),
	oneround: streak("oneround"),
	placement: (ctx) => {
		const scope = (ctx.args[1] ?? "").trim();
		if (!(scope === "all" || scope === "my" || scope === "other")) {
			return false;
		}
		ctx.state.filter.placement = { alive: numberArg(ctx.args[0]), scope };
		return true;
	},
	stimer: countWindow("startTimer"),
	timer: countWindow("timer"),
	weapon: (ctx) => {
		const id = parseIdArg(ctx);
		if (id === null) {
			return false;
		}
		ctx.side.weapons = addToAnyNone(ctx.side.weapons, id, ctx.not);
		return true;
	},
	weaponclass: (ctx) => {
		const name = stripSideSuffixes(ctx.args[0]).toLowerCase();
		if (!name) {
			return false;
		}
		ctx.side.weaponClasses = addToAnyNone(
			ctx.side.weaponClasses,
			name,
			ctx.not
		);
		return true;
	},
};

function parseArgToken(
	head: string,
	args: string[],
	token: string,
	state: ParseState
): boolean {
	const countKey = COUNT_KEYS[head];
	if (countKey) {
		const cmp = parseCompare(args[0], args[1]);
		if (!cmp) {
			return false;
		}
		state.filter.counts = { ...state.filter.counts, [countKey]: cmp };
		return true;
	}
	const parser = Object.hasOwn(ARG_PARSERS, head)
		? ARG_PARSERS[head]
		: undefined;
	if (!parser) {
		return false;
	}
	return parser({
		args,
		not: token.includes("!NOT"),
		side: token.includes("!ENEMY") ? state.target : state.self,
		state,
	});
}

function parseParameterToken(token: string, state: ParseState): void {
	if (!token) {
		return;
	}
	if (token === "alive" || token === "dead") {
		state.self.state = token;
		return;
	}
	if (parseClassOrTeam(token, state)) {
		return;
	}
	const [head = "", ...args] = token.split(";");
	if (!parseArgToken(stripSideSuffixes(head), args, token, state)) {
		state.unknown.push(token);
	}
}

function parseMaps(map: string, state: ParseState): void {
	for (const raw of map.split(",")) {
		const parsed = parseMapRule(raw);
		if (parsed) {
			state.filter.maps = addToAnyNone(
				state.filter.maps,
				parsed.rule,
				parsed.not
			);
		}
	}
}

function parseGamemodes(gamemode: string, state: ParseState): void {
	for (const raw of gamemode.split(",")) {
		const token = raw.trim();
		if (token) {
			state.filter.gamemodes = addToAnyNone(
				state.filter.gamemodes,
				token.replaceAll("!NOT", "").trim().toLowerCase(),
				token.includes("!NOT")
			);
		}
	}
}

/**
 * Normalise legacy LAW parameters into a `LawFilter`. Unknown tokens are kept
 * in `unknown` so the backfill script can report them. Known legacy bugs are
 * fixed on purpose: positive `killtype;`/`damagetype;` tokens now filter (they
 * were ignored), and `cond;x!NOT` means "not in condition x".
 */
export function parseLegacyLawParameters(
	parameters: string,
	map = "",
	gamemode = ""
): { filter: LawFilter; unknown: string[] } {
	const state: ParseState = {
		filter: { v: 1 },
		self: {},
		target: { sameTeam: false, self: false },
		unknown: [],
	};
	for (const raw of parameters.split(",")) {
		parseParameterToken(raw.trim(), state);
	}
	parseMaps(map, state);
	parseGamemodes(gamemode, state);
	if (Object.keys(state.self).length > 0) {
		state.filter.self = state.self;
	}
	const { sameTeam, self, ...targetRest } = state.target;
	if (Object.keys(targetRest).length > 0 || sameTeam || self) {
		state.filter.target = state.target;
	}
	return {
		filter: LawFilterSchema.parse(state.filter),
		unknown: state.unknown,
	};
}

export type LegacyBehaviourChange = "placement" | "aliveCount";

/**
 * Tokens whose meaning changed at the cutover (ARCHITECTURE §16.2 I22):
 * legacy `Client_CheckLaw` ignored `placement;N;scope` (every matching event
 * counted), and an alive-count token (`teamalive;`, `redalive`,
 * `enemyteamalive;` …) without a bare `alive`/`dead` token made the objective
 * never progress. The new engine evaluates both as written, so the backfill
 * lists every definition using them for content review before cutover.
 */
export function legacyBehaviourChanges(
	parameters: string
): LegacyBehaviourChange[] {
	const tokens = parameters
		.split(",")
		.map((t) => t.trim().toLowerCase())
		.filter((t) => t.length > 0);
	const out: LegacyBehaviourChange[] = [];
	if (tokens.some((t) => t.startsWith("placement;"))) {
		out.push("placement");
	}
	const bareState = tokens.some((t) => {
		const base = t.replace("!not", "").replace("!self", "").trim();
		return base === "alive" || base === "dead";
	});
	if (
		!bareState &&
		tokens.some((t) => t.includes("alive") && !t.startsWith("alive"))
	) {
		out.push("aliveCount");
	}
	return out;
}
