// What the game skips without a word when it reads a popfile (titantf/titan#2070): a line whose value is
// missing takes the next line as its value, and a Wave or Mission inside another block never runs. A robot
// with a value the game does not know is dropped whole, and so is a group in a misspelled block (#2255).

/** One word of a popfile: a comment, a quoted text, a bracket or a bare word. */
const TOKEN = /\/\/[^\n]*|"[^"]*"|[{}]|[^\s{}"]+/gu;
/** A condition such as [$SIGSEGV] behind a key or a value. */
const CONDITION = /^\[.*\]$/u;
const NEWLINE = /\n/gu;
const QUOTES = /^"|"$/gu;

/** Blocks that the game only reads outside these ones. */
const NEVER_INSIDE: Record<string, readonly string[]> = {
	mission: ["mission", "templates", "tfbot", "wave", "wavespawn"],
	templates: ["mission", "tfbot", "wave", "wavespawn"],
	wave: ["mission", "templates", "tfbot", "wave", "wavespawn"],
	wavespawn: ["mission", "templates", "tfbot", "wavespawn"],
};

/** The values TF2 knows for these robot settings (tf_populator_spawners.cpp); any other drops the robot. */
const VALUES: Record<string, ReadonlySet<string>> = {
	attributes: new Set([
		"aggressive",
		"airchargeonly",
		"alwayscrit",
		"alwaysfireweapon",
		"autojump",
		"becomespectatorondeath",
		"blastimmune",
		"bulletimmune",
		"disabledodge",
		"fireimmune",
		"holdfireuntilfullreload",
		"ignoreenemies",
		"ignoreflag",
		"miniboss",
		"parachute",
		"projectileshield",
		"removeondeath",
		"retainbuildings",
		"spawnwithfullcharge",
		"suppressfire",
		"teleporttohint",
		"usebosshealthbar",
		"vaccinatorblast",
		"vaccinatorbullets",
		"vaccinatorfire",
	]),
	behaviormodifiers: new Set(["mobber", "push"]),
	skill: new Set(["easy", "expert", "hard", "normal"]),
	weaponrestrictions: new Set(["meleeonly", "primaryonly", "secondaryonly"]),
};

/** What can spawn, TF2's own and rafmod's. */
const SPAWNERS = [
	"botnpc",
	"halloweenboss",
	"mob",
	"randomchoice",
	"sentrygun",
	"squad",
	"tank",
	"tfbot",
];
/** The only blocks these ones hold. */
const ONLY_INSIDE: Record<string, readonly string[]> = {
	randomchoice: SPAWNERS,
	squad: SPAWNERS,
	wavespawn: [
		...SPAWNERS,
		"doneoutput",
		"firstspawnoutput",
		"lastspawnoutput",
		"pointtemplate",
		"spawntemplate",
		"startwaveoutput",
	],
};
/** Blocks around a robot. The game skips a robot setting that stands in one of them (#4283). */
const AROUND_ROBOTS = new Set(["randomchoice", "squad", "wavespawn"]);

interface Key {
	line: number;
	name: string;
}

/** The lines of a popfile that the game reads another way than they look. */
export function missionFaults(text: string): string[] {
	const faults: string[] = [];
	const open: string[] = [];
	let key: Key | null = null;
	let line = 1;
	let seen = 0;
	for (const match of text.matchAll(TOKEN)) {
		const [token] = match;
		if (token.startsWith("//") || CONDITION.test(token)) {
			continue;
		}
		line += text.slice(seen, match.index).match(NEWLINE)?.length ?? 0;
		seen = match.index;
		if (token === "{") {
			const name = key?.name.toLowerCase() ?? "";
			const outer = open.find((block) => NEVER_INSIDE[name]?.includes(block));
			if (outer !== undefined) {
				faults.push(`${line}: ${name} inside ${outer}`);
			} else if (ONLY_INSIDE[open.at(-1) ?? ""]?.includes(name) === false) {
				faults.push(`${line}: ${open.at(-1)} has no block ${name}`);
			}
			open.push(name);
			key = null;
		} else if (token === "}") {
			if (key !== null) {
				faults.push(`${key.line}: no value for ${key.name}`);
			}
			open.pop();
			key = null;
		} else if (key === null) {
			key = { line, name: token.replaceAll(QUOTES, "") };
		} else {
			// A script of many lines may start on the line below its key.
			if (key.line !== line && !token.includes("\n")) {
				faults.push(`${key.line}: no value for ${key.name}`);
			}
			const value = token.replaceAll(QUOTES, "");
			const known = VALUES[key.name.toLowerCase()];
			if (known?.has(value.toLowerCase()) === false) {
				faults.push(`${key.line}: ${key.name} cannot be ${value}`);
			}
			const block = open.at(-1) ?? "";
			if (known && AROUND_ROBOTS.has(block)) {
				faults.push(`${key.line}: ${key.name} in ${block}, not in its robot`);
			}
			key = null;
		}
	}
	return faults;
}
