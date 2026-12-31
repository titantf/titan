// Slender Fortress boss profiles (titantf/titan#43): the names of the settings. sf2.smx 1.8 reads nothing of the
// 1.6 layout ("attack_damage", "animation_idle", "sound_idle" { "1" "x.wav" }) and says nothing about it: such a
// boss walks without animations and voice, and its attacks never hit. The layout it reads:
//   "attacks"    { "1" { "range" "damage" ... } }
//   "animations" { "idle" { "1" { "name" "playbackrate" ... } } }
//   "sound_idle" { "volume" ... "paths" { "1" "x.wav" } }, or one such block per attack: { "1" { "paths" { } } }
//   "companions" { "1" { "bosses" { "1" "boss" } } }
// `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { LOOPED_SONGS, SONGS } from "./sf2-songs";
import { SLENDER } from "./slender-source";

const PACKS = join(
	import.meta.dir,
	"../../game/tf/addons/sourcemod/configs/sf2/profiles/packs"
);

/** A comment, a quoted text, a brace, or a word without quotes. */
const TOKEN = /\/\/[^\n]*|"([^"]*)"|[{}]|[^\s{}"]+/g;
const DIFFICULTY = /_(?:easy|hard|insane|nightmare|apollyon)$/;
const DIGIT = /\d/g;

/** Names of the 1.6 layout, without difficulty: the plugin has another name, or another place, for each. */
const OLD_NAMES = [
	/^turnrate$/,
	/^search_(?:range|sound_range|alert_|chase_|wander_)/,
	/^(?:ash_ragdoll_on_kill|auto_chase_count|chase_upon_look)$/,
	/^engine_sound/,
	/^(?:chase_initial_timer|spawn_timer|stun_duration|rage_timer|flee_delay_time)$/,
	/^attack_(?!props|weaponsenable|weapontypeint|damageforce$|damage_vs_props$)/,
	/^animation_(?:idle|walk|run|attack|shoot|stun|chaseinitial|rage|spawn|fleestart|heal|deathcam)/,
	/^sound_(?!static_).*_(?:volume|cooldown_min|cooldown_max|channel|level|pitch)$/,
];

/** The names the plugin looks for (exact, with case). */
const ANIMATIONS = new Set(
	"idle walk walkalert attack shoot run stun chaseinitial rage spawn fleestart heal deathcam crawlwalk crawlrun".split(
		" "
	)
);
const ANIMATION_KEYS = new Set(
	"name playbackrate footstepinterval cycle duration".split(" ")
);
/** The boss stands still for as long as the animation says. */
const PAUSES = [
	{ kind: "chaseinitial", setting: "use_chase_initial_animation" },
	{ kind: "spawn", setting: "spawn_animation" },
	{ kind: "stun", setting: "stun_enabled" },
];
const ATTACK_KEYS = new Set(
	`type range damage damage_vs_props damageforce damagetype punchvel delay duration endafter fov spread
	begin_range begin_fov cooldown repeat max_repeats ignore_always_looking weapontype weapontypeint
	lifesteal lifesteal_duration pull_player_in deathcam_on_low_health disappear_upon_damaging
	dont_interrupt_chaseinitial explosivedance_radius cancel_los cancel_distance gestures
	use_on_difficulty block_on_difficulty use_on_health block_on_health
	run_enabled run_speed run_duration run_delay
	bullet_count bullet_damage bullet_spread bullet_offset bullet_tracer
	projectiletype projectile_damage projectile_speed projectile_radius projectile_deviation projectile_crits
	projectile_count projectile_offset projectile_iceslow_duration projectile_iceslow_percent
	fire_trail fire_iceball_trail rocket_model
	laser_damage laser_size laser_color_r laser_color_g laser_color_b laser_attachment laser_attachment_name
	laser_duration laser_noise laser_offset`.split(/\s+/)
);
const ATTACK_SOUNDS = new Set(
	"sound_attackenemy sound_hitenemy sound_missenemy sound_bulletshoot sound_attackshootprojectile".split(
		" "
	)
);
const SOUNDS = new Set([
	...ATTACK_SOUNDS,
	...`sound_idle sound_alertofenemy sound_chasingenemy sound_chaseenemyinitial sound_stun sound_attack_killed
	sound_attack_killed_all sound_attack_killed_client sound_rage sound_rage_2 sound_rage_3 sound_heal_self
	sound_footsteps sound_chase_music sound_chase_visible sound_alert_music sound_idle_music
	sound_move sound_move_single sound_scare_player sound_jumpscare sound_sight sound_spawn_all sound_spawn_local
	sound_player_deathcam sound_player_deathcam_all sound_player_deathcam_local sound_player_deathcam_overlay
	sound_music sound_music_hard sound_music_insane sound_music_nightmare sound_music_apollyon sound_music_outro
	sound_static sound_static_loop_local sound_static_shake_local
	sound_proxy_spawn sound_proxy_idle sound_proxy_hurt sound_proxy_death`.split(
		/\s+/
	),
]);
/** From the old server: the plugin has no such sounds, and nothing took their place. */
const NOT_PLAYED = new Set([
	"sound_20dollars",
	"sound_20dollars_music",
	"sound_player",
]);

/** The music of a boss. The plugin starts it once; "repeat" "1" starts it again when the file ends (#4299). */
const MUSIC = new Set([
	"sound_chase_music",
	"sound_chase_visible",
	"sound_alert_music",
	"sound_idle_music",
]);
/** Music without a loop in the file that is shorter than a chase can be. */
const SHORT_MUSIC = new Set([
	"slender/gaster_jp/gaster_chasing.mp3",
	"slender/gaster_jp/gaster_alert666.mp3",
	"slender/fiddlesticks/chase.mp3",
	"titan/sf2/woody/chase.mp3",
	"slender/satori/chase.mp3",
	"slender/satori/search.mp3",
	"slender/memphis/music_chase.mp3",
	"slender/memphis/music_alert.mp3",
	"slender/garg/gargsearch_adpcm.wav",
	"slender/horror/choir_cluster_loop3_horror.wav",
	"slender/cartooncat/search.wav",
	"slender/merasmus/meraschasemusic.mp3",
	"slender/cof/craig/chasetheme.mp3",
	"slender/pyromeem/chase.mp3",
]);
const OWN_SONG = /^sound_music(?=_[a-z]+$|$)/u;
const READS_REPEAT = /\bkv\.GetNum\("repeat"/;

type Value = string | Setting[];
interface Setting {
	key: string;
	value: Value;
}
interface Boss {
	file: string;
	name: string;
	nodes: Setting[];
}

function parse(source: string): Setting[] {
	const root: Setting[] = [];
	const stack = [root];
	let key: string | undefined;
	for (const match of source.matchAll(TOKEN)) {
		const [token, inner] = match;
		const word = inner ?? token;
		if (token.startsWith("//")) {
			continue;
		}
		if (token === "{") {
			const block: Setting[] = [];
			stack.at(-1)?.push({ key: key ?? "", value: block });
			stack.push(block);
			key = undefined;
		} else if (token === "}") {
			stack.pop();
		} else if (key === undefined) {
			key = word;
		} else {
			stack.at(-1)?.push({ key, value: word });
			key = undefined;
		}
	}
	return root;
}

/** The settings of a block; none where the setting is a text or is not there. */
const inner = (node: Setting | undefined): Setting[] => {
	const value = node?.value;
	return Array.isArray(value) ? value : [];
};
const find = (nodes: Setting[], key: string) =>
	nodes.find((node) => node.key.toLowerCase() === key);
const text = (nodes: Setting[], key: string) => {
	const value = find(nodes, key)?.value;
	return typeof value === "string" ? value : "";
};
const plain = (key: string) => key.toLowerCase().replace(DIFFICULTY, "");
/** The highest value of a setting over all difficulties. */
const highest = (nodes: Setting[], key: string) =>
	Math.max(
		0,
		...nodes
			.filter((node) => plain(node.key) === key)
			.map((node) => Number(node.value))
	);

const BOSSES: Boss[] = readdirSync(PACKS, {
	recursive: true,
	withFileTypes: true,
})
	.filter((entry) => entry.isFile() && entry.name.endsWith(".cfg"))
	.map((entry) => join(entry.parentPath, entry.name))
	.flatMap((file) =>
		parse(readFileSync(file, "utf8")).map((boss) => ({
			name: boss.key.toLowerCase(),
			file: relative(PACKS, file).replaceAll("\\", "/"),
			nodes: inner(boss),
		}))
	);

/** Every setting with its place, in one order. */
const flat = (nodes: Setting[], place = ""): string[] =>
	nodes
		.flatMap(({ key, value }) => {
			const path = `${place}/${key.toLowerCase()}`;
			return Array.isArray(value) ? flat(value, path) : [`${path} ${value}`];
		})
		.sort();

/** What `check` finds wrong, with the file in front. */
const faults = (check: (nodes: Setting[]) => string[]) =>
	BOSSES.flatMap(({ file, nodes }) =>
		check(nodes).map((fault) => `${file}: ${fault}`)
	);

describe("Slender Fortress boss settings the plugin reads (#43)", () => {
	test("there are bosses", () => {
		expect(BOSSES.length).toBeGreaterThan(200);
	});

	test("no setting has its name of the 1.6 layout", () => {
		const bad = faults((nodes) => {
			// A statue has no animations, in no layout.
			const statue = text(nodes, "type") === "1";
			return nodes
				.map((node) => node.key)
				.filter((key) => OLD_NAMES.some((old) => old.test(plain(key))))
				.filter((key) => !(statue && key.startsWith("animation_")));
		});
		expect(bad).toEqual([]);
	});

	test("every attack has settings the plugin reads, and can hurt", () => {
		const bad = faults((nodes) =>
			inner(find(nodes, "attacks")).flatMap((attack, i) => {
				const keys = inner(attack);
				const wrong = keys
					.map((node) => node.key)
					.filter((key) => !ATTACK_KEYS.has(plain(key)))
					.map((key) => `attack ${attack.key}: ${key}`);
				if (attack.key !== String(i + 1)) {
					wrong.push(`attack ${attack.key} is number ${i + 1}`);
				}
				// Type 0 is a blow. A boss with a kill radius kills by touch, and may have an empty attack.
				const blow = ["", "0"].includes(text(keys, "type"));
				const reaches =
					highest(keys, "range") > 0 && highest(keys, "damage") > 0;
				if (blow && !reaches && highest(nodes, "kill_radius") === 0) {
					wrong.push(`attack ${attack.key} never hurts`);
				}
				return wrong;
			})
		);
		expect(bad).toEqual([]);
	});

	test("an effect on hit names an attack the boss has", () => {
		const bad = faults((nodes) => {
			const attacks = inner(find(nodes, "attacks")).length;
			return nodes
				.filter((node) => node.key.toLowerCase().endsWith("_attack_indexs"))
				.filter((node) =>
					(String(node.value).match(DIGIT) ?? []).some(
						(digit) => Number(digit) > attacks
					)
				)
				.map((node) => `${node.key} ${node.value} of ${attacks}`);
		});
		expect(bad).toEqual([]);
	});

	test("every animation has a name the plugin looks for", () => {
		const bad = faults((nodes) =>
			inner(find(nodes, "animations")).flatMap((kind) => [
				...(ANIMATIONS.has(kind.key) ? [] : [`animations ${kind.key}`]),
				...inner(kind).flatMap((animation) =>
					inner(animation)
						.filter((node) => !ANIMATION_KEYS.has(plain(node.key)))
						.map((node) => `${kind.key} ${animation.key}: ${node.key}`)
				),
			])
		);
		expect(bad).toEqual([]);
	});

	test("a pause for an animation has that animation and its length", () => {
		const bad = faults((nodes) => {
			const animations = inner(find(nodes, "animations"));
			return PAUSES.filter(({ setting }) => text(nodes, setting) === "1")
				.filter(
					({ kind }) =>
						!inner(find(animations, kind)).some(
							(animation) => highest(inner(animation), "duration") > 0
						)
				)
				.map(({ kind, setting }) => `${setting} without ${kind} duration`);
		});
		expect(bad).toEqual([]);
	});

	test("every sound has a name the plugin plays, and its files in paths", () => {
		const bad = faults((nodes) =>
			nodes
				.filter((node) => node.key.toLowerCase().startsWith("sound_"))
				.filter((node) => Array.isArray(node.value))
				.filter((node) => !NOT_PLAYED.has(node.key))
				.flatMap((sound) => {
					if (!SOUNDS.has(sound.key)) {
						return [`unknown ${sound.key}`];
					}
					const parts = inner(sound);
					const perAttack =
						ATTACK_SOUNDS.has(sound.key) && !find(parts, "paths");
					const groups = perAttack ? parts.map(inner) : [parts];
					// In 1.6 the files ("1" "x.wav") were right below the name of the sound.
					return groups.some(
						(group) => find(group, "1") || (perAttack && !find(group, "paths"))
					)
						? [`${sound.key} without paths`]
						: [];
				})
		);
		expect(bad).toEqual([]);
	});

	test("short boss music starts again when it ends (#4299)", () => {
		const found = new Set<string>();
		const bad = faults((nodes) =>
			nodes
				.filter((node) => MUSIC.has(node.key))
				.flatMap((sound) => {
					const files = inner(find(inner(sound), "paths"))
						.map((node) => String(node.value).replaceAll("\\", "/"))
						.filter((file) => SHORT_MUSIC.has(file));
					for (const file of files) {
						found.add(file);
					}
					return files.length > 0 && text(inner(sound), "repeat") !== "1"
						? [`${sound.key} without repeat`]
						: [];
				})
		);
		expect(bad).toEqual([]);
		expect(found).toEqual(SHORT_MUSIC);
	});

	test("the own song of a boss starts again when it ends (#5306)", () => {
		const found = new Set<string>();
		const bad = faults((nodes) =>
			nodes
				.filter((node) => OWN_SONG.test(node.key) && Array.isArray(node.value))
				.flatMap((sound) => {
					const loop = sound.key.replace(OWN_SONG, "sound_music_loop");
					const time = Number(text(nodes, loop));
					return inner(find(inner(sound), "paths"))
						.map((node) => String(node.value))
						.filter((file) => !LOOPED_SONGS.has(file))
						.filter((file) => {
							found.add(file);
							const length = SONGS.get(file) ?? 0;
							// Later than the end is silence, much earlier cuts the song.
							return time > length || time < length - 1;
						})
						.map((file) => `${loop} ${time} for ${file}`);
				})
		);
		expect(bad).toEqual([]);
		expect(found).toEqual(new Set(SONGS.keys()));
	});

	test("the plugin reads repeat, and only music has it", () => {
		const source = join(
			import.meta.dir,
			"../../game",
			SLENDER,
			"include/sf2/profiles/profiles.inc"
		);
		expect(readFileSync(source, "utf8")).toMatch(READS_REPEAT);
		const bad = faults((nodes) =>
			nodes
				.filter((node) => node.key.toLowerCase().startsWith("sound_"))
				.filter((node) => !MUSIC.has(node.key) && find(inner(node), "repeat"))
				.map((node) => `${node.key} has repeat`)
		);
		expect(bad).toEqual([]);
	});

	// A pack loads after core, and its copy of a core boss takes the place of the one in core.
	test("a copy of a core boss in another pack has the settings of core", () => {
		const settings = ({ nodes }: Boss) =>
			flat(nodes).filter(
				(line) => !line.startsWith("/enable_random_selection ")
			);
		const core = BOSSES.filter(({ file }) => file.startsWith("core/"));
		const copies = BOSSES.filter(({ file }) => !file.startsWith("core/"));
		const pairs = core.flatMap((boss) =>
			copies
				.filter(({ name }) => name === boss.name)
				.map((copy) => ({ boss, copy }))
		);
		expect(pairs.length).toBeGreaterThan(2);
		for (const { boss, copy } of pairs) {
			expect({ file: copy.file, settings: settings(copy) }).toEqual({
				file: copy.file,
				settings: settings(boss),
			});
		}
	});

	test("a boss with a loop time for its own song has that song (#4297)", () => {
		// Without the song the plugin still turns the page, alert and chase music off.
		const bad = faults((nodes) => {
			const song = Boolean(find(nodes, "sound_music"));
			return Number(text(nodes, "sound_music_loop")) > 0 && !song
				? ["sound_music_loop without sound_music"]
				: [];
		});
		expect(bad).toEqual([]);
	});

	test("static close to a boss is a switch and a distance (#4297)", () => {
		const bad = faults((nodes) => {
			const near = text(nodes, "static_on_radius");
			const wrong = ["", "0", "1"].includes(near)
				? []
				: [`static_on_radius ${near}`];
			if (near === "1" && highest(nodes, "static_radius") === 0) {
				wrong.push("static_on_radius without static_radius");
			}
			return wrong;
		});
		expect(bad).toEqual([]);
	});

	test("the steps of a boss that walks are heard (#4383)", () => {
		// sound_move is for statues; the plugin plays sound_footsteps, at the footstepinterval of the animation.
		const bad = faults((nodes) => {
			if (text(nodes, "type") !== "2") {
				return [];
			}
			const files = (key: string) =>
				inner(find(inner(find(nodes, key)), "paths")).length;
			const steps = files("sound_footsteps") > 0;
			const animations = inner(find(nodes, "animations"));
			const timed = ["walk", "run"].some((kind) =>
				inner(find(animations, kind)).some(
					(animation) => highest(inner(animation), "footstepinterval") > 0
				)
			);
			return [
				...(files("sound_move") > 0 && !steps
					? ["sound_move without sound_footsteps"]
					: []),
				...(steps && !timed
					? ["sound_footsteps without footstepinterval"]
					: []),
			];
		});
		expect(bad).toEqual([]);
	});

	test("every boss has eyes above the floor (#4384)", () => {
		const bad = faults((nodes) =>
			Number(text(nodes, "eye_pos").trim().split(" ").at(-1)) > 0
				? []
				: ["no eye_pos"]
		);
		expect(bad).toEqual([]);
	});

	test("a boss that stuns on a hit has a kind of stun (#4482)", () => {
		// Without player_stun_type the plugin shows the effect, but does not slow the player.
		const bad = faults((nodes) =>
			text(nodes, "player_stun_on_hit") === "1" &&
			Number(text(nodes, "player_stun_type")) < 1
				? ["player_stun_on_hit without player_stun_type"]
				: []
		);
		expect(bad).toEqual([]);
	});

	test("companions are groups of bosses", () => {
		const groups = BOSSES.flatMap(({ nodes }) =>
			inner(find(nodes, "companions"))
		);
		expect(groups.length).toBeGreaterThan(20);
		expect(
			groups.filter((group) => inner(find(inner(group), "bosses")).length === 0)
		).toEqual([]);
	});

	test("the message of a kill names the player", () => {
		const bad = faults((nodes) =>
			inner(find(nodes, "chat_message_upon_death"))
				.map((node) => String(node.value))
				.filter((message) => !message.includes("[PLAYER]"))
		);
		expect(bad).toEqual([]);
	});
});
