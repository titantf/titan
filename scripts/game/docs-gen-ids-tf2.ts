/**
 * Supported-ID pages of TF2's own IDs (scripts/game/docs-gen-ids.ts): player
 * conditions, item attributes, unusual effects and particle systems.
 */
import { LOST_TRAIL_SPECIAL } from "../../packages/game-contract/src/domains/presentation-gamemodes/unusual-lists";
import {
	ATTRIBUTES_SNAPSHOT,
	pluginFiles,
	readTfAttributes,
	readTfConditions,
	snapshotSource,
	spArray,
	TFCOND_SNAPSHOT,
	usesBy,
	zipArrays,
} from "./docs-gen-ids-data";
import {
	code,
	codes,
	idLink,
	type Page,
	table,
	text,
	WIKI_ADDCOND,
	WIKI_ATTRIBUTES,
} from "./docs-gen-ids-mdx";
import { LOST_DATA_PATH, RESPAWN_DATA_PATH } from "./gen-unusuals";

const TFCOND_USE_RE = /\b(TFCond_\w+)/gu;

/** Throws when a row would ship without its name (titantf/titan#1347). */
function requireNames(page: string, missing: string[], fix: string) {
	if (missing.length > 0) {
		throw new Error(
			`docs-gen-ids: ${page}: no name or ID for ${missing.join(", ")}. ${fix}`
		);
	}
}

export function conditionsPage(): Page {
	const uses = usesBy(TFCOND_USE_RE);
	const conditions = readTfConditions();
	const known = new Set(conditions.flatMap((c) => c.names));
	const nameless = conditions.filter((c) => c.names.length === 0);
	const unknown = [...uses.keys()].filter((name) => !known.has(name));
	requireNames(
		"conditions",
		[...nameless.map((c) => String(c.id)), ...unknown.sort()],
		`Every condition needs its TFCond name, and every TFCond_* name the plugins use must be in ${TFCOND_SNAPSHOT}: refresh it (bun scripts/game/docs-gen-ids.ts --tfcond <tf2.inc>) or fix the plugin.`
	);
	const rows = conditions.map((c) => {
		const plugins = new Set<string>();
		for (const name of c.names) {
			for (const p of uses.get(name) ?? []) {
				plugins.add(p);
			}
		}
		return [
			`[${c.id}](${WIKI_ADDCOND})`,
			codes(c.names),
			text(c.description),
			codes([...plugins].sort()),
		];
	});
	const used = rows.filter((r) => r[3] !== "").length;
	return {
		body: [
			`Every TF2 player condition (\`TFCond\`), numbered as SourceMod's \`tf2.inc\` numbers it: ${text(snapshotSource(TFCOND_SNAPSHOT))}. The numbers are the ones \`addcond <id>\` takes in the game console. Each ID links to the TF2 wiki's [addcond](${WIKI_ADDCOND}) cheat, whose conditions list describes every condition.`,
			"Contract, quest and challenge objectives take these numbers in their law filter (`conditions.all`: every listed condition active, `conditions.none`: none of them active). **Used by** lists the Titan plugins that check or apply the condition by name.",
			`${conditions.length} conditions, ${used} of them used by Titan plugins.`,
			table(
				"TF2 conditions",
				["ID", "Name in SourceMod", "Effect", "Used by"],
				rows
			),
		],
		description:
			"Every TF2 player condition (TFCond) with its number, its effect and the Titan plugins that use it.",
		slug: "conditions",
		title: "TF2 conditions",
	};
}

/* -------------------------------- attributes ------------------------------- */

const ATTR_NAME_RE =
	/\bTF2Attrib_(SetByName|GetByName|RemoveByName)\s*\([^,()]+,\s*"([^"]+)"/gu;
const ATTR_INDEX_RE =
	/\bTF2Attrib_(SetByDefIndex|GetByDefIndex|RemoveByDefIndex)\s*\([^,()]+,\s*(\d+|[A-Z][A-Z0-9_]*)\s*[,)]/gu;
const DEFINE_RE = /^#define\s+([A-Z][A-Z0-9_]*)\s+(\d+)\b/gmu;
const ACTION: Record<string, string> = {
	GetByDefIndex: "read",
	GetByName: "read",
	RemoveByDefIndex: "remove",
	RemoveByName: "remove",
	SetByDefIndex: "set",
	SetByName: "set",
};

interface AttributeRow {
	actions: Set<string>;
	id?: number;
	name?: string;
	plugins: Set<string>;
}

interface AttributeUse {
	fn: string;
	id?: number;
	name?: string;
	plugin: string;
}

/** Every fixed attribute name or index the plugins pass to tf2attributes. */
function attributeUses(): AttributeUse[] {
	const uses: AttributeUse[] = [];
	for (const file of pluginFiles()) {
		const defines = new Map<string, number>();
		for (const m of file.raw.matchAll(DEFINE_RE)) {
			defines.set(m[1] ?? "", Number(m[2]));
		}
		for (const m of file.code.matchAll(ATTR_NAME_RE)) {
			uses.push({ fn: m[1] ?? "", name: m[2] ?? "", plugin: file.plugin });
		}
		for (const m of file.code.matchAll(ATTR_INDEX_RE)) {
			const arg = m[2] ?? "";
			const id = defines.get(arg) ?? Number(arg);
			// An index held in a variable is config-driven: see the page intro.
			if (!Number.isNaN(id)) {
				uses.push({ fn: m[1] ?? "", id, plugin: file.plugin });
			}
		}
	}
	return uses;
}

/** A use resolved against TF2's `id → name` table (either half may miss). */
function resolveUse(use: AttributeUse, names: Map<number, string>) {
	const id = use.id ?? [...names].find(([, n]) => n === use.name)?.[0];
	const name = use.name ?? (id === undefined ? undefined : names.get(id));
	return { id, name };
}

const REFRESH_ATTRIBUTES = `fix the plugin's attribute name or ID, or refresh ${ATTRIBUTES_SNAPSHOT} from TF2's tf/scripts/items/items_game.txt (bun scripts/game/docs-gen-ids.ts --attributes <items_game.txt> "<source>"; SteamDatabase/GameTracking-TF2 on GitHub tracks the file).`;

/**
 * The snapshot rows: TF2's attributes (`all`, read from items_game.txt) that
 * the plugins use; throws when a plugin uses one TF2 doesn't have.
 */
export function usedAttributes(all: Map<number, string>): Map<number, string> {
	const used = new Map<number, string>();
	const unknown: string[] = [];
	for (const use of attributeUses()) {
		const { id } = resolveUse(use, all);
		const name = id === undefined ? undefined : all.get(id);
		if (id === undefined || name === undefined) {
			unknown.push(`${use.id ?? JSON.stringify(use.name)} (${use.plugin})`);
		} else {
			used.set(id, name);
		}
	}
	requireNames(
		"items_game.txt",
		unknown,
		"TF2 has no such attribute: fix the plugin's attribute name or ID."
	);
	return new Map([...used].sort((a, b) => a[0] - b[0]));
}

/**
 * Attributes the plugins set, read or remove by a fixed name or index, each
 * with its TF2 ID and name from the attribute snapshot; throws when one has no
 * match there (a name TF2 doesn't know, or an ID the snapshot lacks).
 */
export function attributeRows(): AttributeRow[] {
	const names = readTfAttributes();
	const rows = new Map<string, AttributeRow>();
	for (const use of attributeUses()) {
		const { id, name } = resolveUse(use, names);
		const key = id === undefined ? `name:${name}` : `id:${id}`;
		const r = rows.get(key) ?? { actions: new Set(), plugins: new Set() };
		r.id = id;
		r.name = name;
		r.actions.add(ACTION[use.fn] ?? use.fn);
		r.plugins.add(use.plugin);
		rows.set(key, r);
	}
	const sorted = [...rows.values()].sort(
		(a, b) =>
			(a.id ?? Number.MAX_SAFE_INTEGER) - (b.id ?? Number.MAX_SAFE_INTEGER) ||
			(a.name ?? "").localeCompare(b.name ?? "")
	);
	const missing = sorted.filter((r) => r.id === undefined || !r.name);
	const label = (r: AttributeRow) =>
		`${r.id ?? JSON.stringify(r.name)} (${[...r.plugins].join(", ")})`;
	requireNames(
		"attributes",
		missing.map(label),
		`Every attribute needs both from ${ATTRIBUTES_SNAPSHOT}: ${REFRESH_ATTRIBUTES}`
	);
	return sorted;
}

export function attributesPage(): Page {
	const rows = attributeRows().map((r) => [
		`[${r.id}](${WIKI_ATTRIBUTES})`,
		code(r.name ?? ""),
		[...r.actions].sort().join(", "),
		codes([...r.plugins].sort()),
	]);
	return {
		body: [
			`TF2 item attributes (tf2attributes) that Titan plugins set, read or remove by a fixed name or attribute ID. Where the code gives only one of the two, the other comes from ${text(snapshotSource(ATTRIBUTES_SNAPSHOT))}. Each ID links to the TF2 wiki's [list of item attributes](${WIKI_ATTRIBUTES}).`,
			"Legend stat blocks (titan-legends content) also accept any attribute of the game, by name or by ID, and apply it as written; those come from content, not from a fixed list.",
			table("attributes", ["ID", "Name", "Action", "Used by"], rows),
		],
		description:
			"TF2 item attributes that Titan plugins set, read or remove, by ID and name.",
		slug: "attributes",
		title: "Item attributes",
	};
}

/* ----------------------------- effects, particles -------------------------- */

const NEW_RE = /^NEW \| /u;
export const cleanName = (s: string): string => s.replace(NEW_RE, "");

export function effectsPage(): Page {
	const special = zipArrays(
		LOST_DATA_PATH,
		"g_sLostSpecial",
		"g_sLostSpecialNames"
	);
	const ids = special.map(([id]) => id).join(",");
	if (ids !== LOST_TRAIL_SPECIAL.join(",")) {
		throw new Error(
			`${LOST_DATA_PATH} and unusual-lists.ts LOST_TRAIL_SPECIAL differ: run bun run game:unusuals`
		);
	}
	return {
		body: [
			"Unusual effect IDs: the value of TF2's `attach particle effect` attribute (ID 134). The **special** lost-trail point of Titan+ (`!lt`, the `plus.set` event) takes one of these IDs; the API allow-lists the same values (`LOST_TRAIL_SPECIAL` of the game contract). They are the game's unusual taunt effects, newest first.",
			`The other lost-trail points and the respawn effects take particle system names instead: see ${idLink("Particles", "particles")}.`,
			table(
				"unusual effects",
				["ID", "Effect"],
				special.map(([id, name]) => [id, text(name)])
			),
		],
		description:
			"Unusual effect IDs (attach particle effect) that the Titan+ special lost trail accepts.",
		slug: "effects",
		title: "Unusual effects",
	};
}

function lostTrails(): { hat: [string, string][]; taunt: [string, string][] } {
	const rows = zipArrays(LOST_DATA_PATH, "g_sLostParticles", "g_sLostNames");
	const from = Number(spArray(LOST_DATA_PATH, "g_iLostTauntFrom")[0]);
	return { hat: rows.slice(0, from), taunt: rows.slice(from) };
}

const particleTable = (what: string, rows: [string, string][]) =>
	table(
		what,
		["Particle system", "Name"],
		rows.map(([system, name]) => [code(system), text(name)])
	);

export function particlePages(): Page[] {
	const { hat, taunt } = lostTrails();
	const free = zipArrays(
		RESPAWN_DATA_PATH,
		"g_sRespawnFree",
		"g_sRespawnFreeNames"
	);
	const plus = zipArrays(
		RESPAWN_DATA_PATH,
		"g_sRespawnPlus",
		"g_sRespawnPlusNames"
	);
	const lostIntro = `Particle system names that the five lost-trail points of Titan+ accept (\`!lt\`, the \`plus.set\` event: left and right foot, left and right hand, back). The API allow-lists the same names (\`LOST_TRAIL_PARTICLES\` of the game contract). The special point takes ${idLink("unusual effect IDs", "effects")} instead.`;
	return [
		{
			body: [
				lostIntro,
				`This page lists the ${hat.length} unusual hat effects (newest first, then particles the game ships outside its item schema); the ${taunt.length} unusual taunt effects are on ${idLink("Particles: taunt effects", "particles-taunt")} and the respawn effects on ${idLink("Particles: respawn effects", "particles-respawn")}.`,
				particleTable("lost-trail hat particles", hat),
			],
			description:
				"Particle systems of the Titan+ lost trails: every unusual hat effect.",
			slug: "particles",
			title: "Particles: lost trails",
		},
		{
			body: [
				lostIntro,
				`This page lists the ${taunt.length} unusual taunt effects, newest first; the hat effects are on ${idLink("Particles: lost trails", "particles")}.`,
				particleTable("lost-trail taunt particles", taunt),
			],
			description:
				"Particle systems of the Titan+ lost trails: every unusual taunt effect.",
			slug: "particles-taunt",
			title: "Particles: taunt effects",
		},
		{
			body: [
				"Particle system names that the respawn effect accepts (`!re`, the `cosmetics.set` event). The API allow-lists the same names (`RESPAWN_EFFECTS_FREE` and `RESPAWN_EFFECTS_PLUS` of the game contract).",
				"## Free",
				`${free.length} effects anyone may pick.`,
				particleTable("free respawn effects", free),
				"## Titan+",
				`${plus.length} effects for Titan+: every unusual taunt effect, newest first, then other game particles.`,
				particleTable("Titan+ respawn effects", plus),
			],
			description:
				"Particle systems that the respawn effect accepts, free and Titan+.",
			slug: "particles-respawn",
			title: "Particles: respawn effects",
		},
	];
}
