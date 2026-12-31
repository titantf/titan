/**
 * Staff console: reads an existing server `.cfg` file into a config
 * (staff-server-configs.ts). No zod here: the web editor checks a paste with it
 * before anything is sent.
 */
import {
	type ConfigPart,
	type ConfigPlugin,
	type ConfigSetting,
	cleanPlugin,
	isConfigPlugin,
	isSecretSetting,
	settingNameProblem,
	settingValueProblem,
} from "./staff-server-configs";

const keyOf = (name: string) => name.toLowerCase();

export interface ParsedConfig extends ConfigPart {
	/** Lines left out, as typed; the value of a secret is never repeated. */
	skipped: string[];
}

const NEWLINE_RE = /\r?\n/;
const WORD_RE = /"([^"]*)"|([^\s"]+)/g;

/** The line without its comment: `//` outside quotes, or `#` at the start. */
function withoutComment(raw: string): string {
	if (raw.trimStart().startsWith("#")) {
		return "";
	}
	for (let at = raw.indexOf("//"); at !== -1; at = raw.indexOf("//", at + 2)) {
		if (raw.slice(0, at).split('"').length % 2 === 1) {
			return raw.slice(0, at).trim();
		}
	}
	return raw.trim();
}

type ConfigLine =
	{ plugin: ConfigPlugin } | { setting: ConfigSetting } | { skipped: string };

function readLine(line: string): ConfigLine {
	let words = [...line.matchAll(WORD_RE)].map((m) => m[1] ?? m[2] ?? "");
	const [first = "", second = "", third = ""] = words.map(keyOf);
	if (first === "sm" && second === "plugins") {
		const name = cleanPlugin(words[3] ?? "");
		const on = third === "load";
		return (on || third === "unload") && isConfigPlugin(name)
			? { plugin: { name, on } }
			: { skipped: line };
	}
	if (first === "sm_cvar") {
		words = words.slice(1);
	}
	const [name = "", ...rest] = words;
	if (isSecretSetting(name)) {
		return { skipped: `${name} (holds a secret)` };
	}
	const value = rest.join(" ");
	return rest.length === 0 ||
		settingNameProblem(name) ||
		settingValueProblem(value)
		? { skipped: line }
		: { setting: { name, value } };
}

/**
 * Reads a server's `.cfg` file: `sm plugins load|unload <name>`, `name "value"`
 * and `sm_cvar name value`. Anything else (`exec`, commands) is left out and
 * listed. The last line about a name wins, as on a server.
 */
export function parseConfigText(text: string): ParsedConfig {
	const plugins = new Map<string, ConfigPlugin>();
	const settings = new Map<string, ConfigSetting>();
	const skipped: string[] = [];
	for (const raw of text.split(NEWLINE_RE)) {
		const line = withoutComment(raw);
		if (!line) {
			continue;
		}
		const found = readLine(line);
		if ("plugin" in found) {
			plugins.set(keyOf(found.plugin.name), found.plugin);
		} else if ("setting" in found) {
			settings.set(keyOf(found.setting.name), found.setting);
		} else {
			skipped.push(found.skipped);
		}
	}
	return {
		plugins: [...plugins.values()],
		settings: [...settings.values()],
		skipped,
	};
}
