// Legacy LAW parameters → `LawFilter`: the backfill and the content imports
// read `*_module_parameters`, `*_module_map` and `*_module_gamemode` through
// `parseLegacyLawParameters`, and `legacyBehaviourChanges` lists the tokens
// whose meaning changed at the cutover. The token grammar is in
// ./legacy-tokens.
import type { z } from "zod";
import { addToAnyNone, appendTo, withAppended } from "./filter-append";
import {
	type LawCountsSchema,
	type LawFilter,
	LawFilterSchema,
	type LawPlayerFilter,
	type LawTargetFilter,
	type MapRule,
	type NameRule,
	UNREADABLE_FILTER,
} from "./filter-schema";
import { isGiantNameRules } from "./giant";
import {
	countArg,
	parseCompare,
	parseMatchMarkers,
	stripSideSuffixes,
} from "./legacy-tokens";
import { TF_CLASSES, type TfClass, type TfTeam } from "./vocabulary";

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

/**
 * Mode names in old rules that servers now report another way. Servers say
 * "Freak Fortress x10" and "Official VS Saxton Hale", so those exact names are
 * read as "contains". Orange and Hightower were servers of their own; today
 * their maps run on the x1000 server, so they are read as map rules.
 */
const RENAMED_MODES: Record<string, { map?: string; mode?: string }> = {
	aot: { mode: "*attack on teufort" },
	"freak fortress": { mode: "*freak fortress" },
	hightower: { map: "hightower" },
	orange: { map: "orange" },
	"orange x1000": { map: "orange", mode: "*x1000" },
	"vs saxton hale": { mode: "*vs saxton hale" },
};

/** Tokens the old plugin accepted and never read: they limit nothing. */
const IGNORED_TOKENS = new Set(["human", "robot"]);

/** A map rule, null when the token is empty or its wave is not a number. */
function parseMapRule(raw: string): { not: boolean; rule: MapRule } | null {
	let token = raw.trim();
	if (!token) {
		return null;
	}
	const not = token.includes("!NOT");
	token = token.replaceAll("!NOT", "");
	let wave: number | null | undefined;
	const waveAt = token.indexOf(";wave");
	if (waveAt !== -1) {
		wave = countArg(token.slice(waveAt + 5));
		token = token.slice(0, waveAt);
	}
	const { caseSensitive, match, text: pattern } = parseMatchMarkers(token);
	if (!pattern || wave === null || pattern.includes(";")) {
		return null;
	}
	return {
		not,
		rule: {
			caseSensitive,
			match,
			pattern,
			...(wave === undefined ? {} : { wave }),
		},
	};
}

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

interface ParseState {
	filter: Mutable<LawFilter>;
	names: NameRule[];
	self: Mutable<LawPlayerFilter>;
	target: Mutable<LawTargetFilter>;
	unknown: string[];
}

const SIDE_TOKEN_RE = /^(\w+)!(SELF|ENEMY)$/;

/** `<class|team|state>!SELF|!ENEMY` and the target words. */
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
	if (who === "SELF" && (word === "alive" || word === "dead")) {
		state.self.state = word;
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

const parseIdArg = (ctx: ArgContext): number | null =>
	countArg(stripSideSuffixes(ctx.args[0]));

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
		const max = countArg(ctx.args[0]);
		if (max === null) {
			return false;
		}
		ctx.state.filter.streak = { kind, max };
		return true;
	};

/** `timer;<count>;<seconds>` / `stimer;<count>;<seconds>`. */
const countWindow =
	(field: "startTimer" | "timer"): ArgParser =>
	(ctx) => {
		const count = countArg(ctx.args[0]);
		const seconds = countArg(ctx.args[1]);
		if (count === null || seconds === null) {
			return false;
		}
		ctx.state.filter[field] = { count, seconds };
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
	/** `maxduration;<seconds>`: a mission won within that time (#357). */
	maxduration: (ctx) => {
		const seconds = countArg(ctx.args[0]);
		if (!seconds || ctx.not) {
			return false;
		}
		ctx.state.filter.maxDuration = seconds;
		return true;
	},
	name: (ctx) => {
		const { caseSensitive, match, text } = parseMatchMarkers(
			stripSideSuffixes(ctx.args[0])
		);
		if (!text || ctx.not) {
			return false;
		}
		ctx.state.names = appendTo(ctx.state.names, {
			caseSensitive,
			match,
			value: text,
		});
		return true;
	},
	onelife: streak("onelife"),
	oneround: streak("oneround"),
	placement: (ctx) => {
		const scope = (ctx.args[1] ?? "").trim();
		const alive = countArg(ctx.args[0]);
		if (
			alive === null ||
			!(scope === "all" || scope === "my" || scope === "other")
		) {
			return false;
		}
		ctx.state.filter.placement = { alive, scope };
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
	if (!token || IGNORED_TOKENS.has(token)) {
		return;
	}
	if (token === "alive" || token === "dead") {
		state.self.state = token;
		return;
	}
	if (token === "crit") {
		state.filter.crit = true;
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
		const token = raw.trim();
		// A bare `*` matches every map: no limit.
		if (!token || token === "*") {
			continue;
		}
		const parsed = parseMapRule(token);
		if (parsed) {
			state.filter.maps = addToAnyNone(
				state.filter.maps,
				parsed.rule,
				parsed.not
			);
		} else {
			state.unknown.push(`map ${token}`);
		}
	}
}

function parseGamemodes(gamemode: string, state: ParseState): void {
	const mapLimited = (state.filter.maps?.any?.length ?? 0) > 0;
	for (const raw of gamemode.split(",")) {
		const token = raw.trim();
		if (!token) {
			continue;
		}
		const not = token.includes("!NOT");
		const name = token.replaceAll("!NOT", "").trim().toLowerCase();
		if (!name || name.includes("|")) {
			state.unknown.push(`mode ${token}`);
			continue;
		}
		const bare = name.replaceAll("*", "").replaceAll("#", "").trim();
		const renamed = Object.hasOwn(RENAMED_MODES, bare)
			? RENAMED_MODES[bare]
			: undefined;
		const mode = renamed ? renamed.mode : name;
		if (mode) {
			state.filter.gamemodes = addToAnyNone(state.filter.gamemodes, mode, not);
		}
		// A map the rule names itself is the narrower one (`*cp_orange_x_7`).
		if (renamed?.map && !mapLimited) {
			const rule: MapRule = {
				caseSensitive: false,
				match: "contains",
				pattern: renamed.map,
			};
			state.filter.maps = addToAnyNone(state.filter.maps, rule, not);
		}
	}
}

/**
 * Normalise legacy LAW parameters into a `LawFilter`. Every token that could
 * not be read is in `unknown`: a filter with unknown tokens is wider than its
 * rule, so it must never count (use `readLegacyLaw`). `robot!ENEMY` is any bot
 * and `human!ENEMY` any person, as in the old plugin. Known legacy bugs are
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
		names: [],
		self: {},
		target: { sameTeam: false, self: false },
		unknown: [],
	};
	for (const raw of parameters.split(",")) {
		parseParameterToken(raw.trim(), state);
	}
	parseMaps(map, state);
	parseGamemodes(gamemode, state);
	const [name, ...more] = state.names;
	if (isGiantNameRules(state.names)) {
		// `name;*Giant,name;*Super,…` meant "a giant robot" (#812).
		state.target.giant = true;
	} else if (name) {
		if (more.length > 0) {
			state.target.names = state.names;
		} else {
			state.target.name = name;
		}
	}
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

/** The rule of legacy columns, or why it can not be read (unknown tokens, limits). */
export function readLegacyLaw(
	parameters: string,
	map = "",
	gamemode = ""
):
	| { filter: LawFilter; ok: true }
	| { filter: LawFilter; ok: false; unread: string[] } {
	try {
		const { filter, unknown } = parseLegacyLawParameters(
			parameters,
			map,
			gamemode
		);
		return unknown.length === 0
			? { filter, ok: true }
			: { filter: UNREADABLE_FILTER, ok: false, unread: unknown };
	} catch {
		return { filter: UNREADABLE_FILTER, ok: false, unread: ["limits"] };
	}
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
