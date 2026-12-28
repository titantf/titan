// What a server template means for a server (titantf/titan#690, #1746), in
// one place: which pool it plays, which plugin files are off, and what the
// server applies per map. Pure, so the rules are tested without a database
// (resolve.test.ts); the reads are in ./lookup.ts.
import type {
	ConfigPlugin,
	ResolvedConfig,
	ResolvedValue,
} from "@hype/contracts/staff-server-configs";
import type { ServerPluginOffFrom } from "@hype/contracts/staff-server-plugins";
import {
	type ConfigsCurrentResponse,
	isCorePlugin,
	isSwitchablePlugin,
	PLUGIN_NEEDED_BY,
	pluginBase,
	type TemplateRef,
} from "@hype/game-contract";

/** What these rules read of a template. */
export interface TemplateRules<PoolId> {
	plugins: readonly ConfigPlugin[];
	poolId: PoolId | null;
}

/**
 * The pool a server plays: its template's pool wins over the pool staff gave
 * the server itself. A template without a pool leaves the server's own.
 */
export function poolOf<PoolId>(
	own: PoolId | null | undefined,
	template: TemplateRules<PoolId> | null | undefined
): PoolId | null {
	return template?.poolId ?? own ?? null;
}

/** A plugin file that is off on a server, and the level that has it off. */
export interface OffPlugin {
	file: string;
	from: ServerPluginOffFrom;
}

/** What is off on a server, and what is switched off but has to stay on. */
export interface PluginSwitches {
	/** The files that need it, by the lowercase file that stays on for them. */
	kept: ReadonlyMap<string, readonly string[]>;
	off: OffPlugin[];
}

/** The plugin lists that hold for a whole server, whatever its map. */
export interface PluginLevels {
	/** The All servers template: every server reads it, with a template or not. */
	all: readonly ConfigPlugin[];
	/** The plugins of features whose flag is off, without `.smx`. */
	flags: readonly string[];
	/** Files staff switched off one by one before the exceptions. */
	own: readonly string[];
	/** The files of the server's last report; null: it never sent one. */
	reported: readonly string[] | null;
	/** The server's exceptions. */
	server: readonly ConfigPlugin[];
	/** Empty for a server on no template. */
	template: readonly ConfigPlugin[];
}

/**
 * The plugins that stop working without `file` and are not off themselves.
 * Only the ones the server has count; for a server that never reported, all do.
 */
function neededBy(
	file: string,
	off: ReadonlyMap<string, OffPlugin>,
	reported: readonly string[] | null
): string[] {
	const names = PLUGIN_NEEDED_BY[pluginBase(file)] ?? [];
	const offNames = new Set([...off.keys()].map(pluginBase));
	return names.filter(
		(name) =>
			!offNames.has(name) &&
			(reported?.some((have) => pluginBase(have) === name) ?? true)
	);
}

/**
 * The files a server moves to `plugins/disabled/`, each once: a later level
 * wins, so an exception that has a plugin on keeps it although the template
 * has it off. A feature flag that is off comes last: no level brings its
 * plugin back. Left out are the core plugins and names below `disabled/` (a
 * map config loads those; off is how they already are), and a plugin another
 * one on the server still needs: that one would fail to load (`kept`).
 */
export function pluginSwitches(levels: PluginLevels): PluginSwitches {
	const out = new Map<string, OffPlugin>();
	const apply = (from: ServerPluginOffFrom, file: string, on: boolean) => {
		const key = file.toLowerCase();
		if (key.startsWith("disabled/") || !isSwitchablePlugin(file)) {
			return;
		}
		if (on) {
			out.delete(key);
		} else {
			out.set(key, { file: out.get(key)?.file ?? file, from });
		}
	};
	const applyList = (
		from: ServerPluginOffFrom,
		plugins: readonly ConfigPlugin[]
	) => {
		for (const { name, on } of plugins) {
			apply(from, `${name}.smx`, on);
		}
	};
	applyList("all", levels.all);
	applyList("template", levels.template);
	for (const file of levels.own) {
		apply("server", file, false);
	}
	applyList("server", levels.server);
	for (const name of levels.flags) {
		apply("flag", `${name}.smx`, false);
	}
	// Until nothing changes: one that stays on may need another one itself.
	const kept = new Map<string, readonly string[]>();
	let before: number;
	do {
		before = kept.size;
		for (const key of [...out.keys()]) {
			const needs = neededBy(key, out, levels.reported);
			if (needs.length > 0) {
				kept.set(key, needs);
				out.delete(key);
			}
		}
	} while (kept.size > before);
	return { kept, off: [...out.values()] };
}

/**
 * Does a plugin that is off on the whole server stay off on a map that has it
 * on? A feature flag that is off wins over everything, the server's exceptions
 * win over the game mode, and any other level gives way to the map.
 */
const staysOff = (
	off: OffPlugin | undefined,
	level: ResolvedValue["from"]
): boolean =>
	off?.from === "flag" || (off?.from === "server" && level === "pack");

/**
 * Is this one the server reads per map? What a game mode or a map line says is,
 * and so is an exception that turns on a plugin from `plugins/disabled/`: the
 * list of GET /plugins/wanted only takes plugins off.
 */
const isPerMap = ({ from, name, value }: ResolvedValue): boolean =>
	from === "pack" ||
	from === "map" ||
	(from === "server" &&
		value === "on" &&
		name.toLowerCase().startsWith("disabled/"));

/**
 * GET /configs/current from the resolved config of a server and map: every
 * setting, and only the plugins of `isPerMap` (what else holds for the whole
 * server is in GET /plugins/wanted). A server loads a plugin that
 * is on here from `plugins/disabled/` when it is in `off`, what is off on the
 * whole server. Never a core plugin off.
 */
export function currentConfigs(
	resolved: Pick<ResolvedConfig, "plugins" | "settings">,
	template: TemplateRef | null,
	off: readonly OffPlugin[] = []
): ConfigsCurrentResponse {
	const offOf = new Map(off.map((entry) => [pluginBase(entry.file), entry]));
	return {
		plugins: resolved.plugins
			.filter(isPerMap)
			.filter(
				({ from, name, value }) =>
					value !== "on" ||
					!staysOff(offOf.get(pluginBase(`${name}.smx`)), from)
			)
			.map((entry) => ({ name: entry.name, on: entry.value === "on" }))
			.filter(({ name, on }) => on || !isCorePlugin(`${name}.smx`)),
		settings: resolved.settings.map(({ name, value }) => ({ name, value })),
		template,
	};
}
