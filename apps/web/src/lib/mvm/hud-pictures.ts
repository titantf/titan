// The wave bar pictures TF2 draws for robots that are more than their class
// (`materials/hud/leaderboard_class_*`), kept in
// public/hud/tf2/leaderboard/<name>.webp.

const PICTURES: ReadonlySet<string> = new Set([
	"demo_bomber",
	"demo_burst",
	"demoknight",
	"demoknight_samurai",
	"heavy_champ",
	"heavy_chief",
	"heavy_deflector",
	"heavy_deflector_healonkill",
	"heavy_deflector_push",
	"heavy_gru",
	"heavy_heater",
	"heavy_mittens",
	"heavy_shotgun",
	"heavy_steelfist",
	"heavy_urgent",
	"medic_uber",
	"pyro_flare",
	"scout_bat",
	"scout_bonk",
	"scout_fan",
	"scout_giant_fast",
	"scout_jumping",
	"scout_shortstop",
	"scout_stun",
	"scout_stun_armored",
	"sentry_buster",
	"sniper_bow",
	"sniper_bow_multi",
	"sniper_jarate",
	"sniper_sydneysleeper",
	"soldier_backup",
	"soldier_barrage",
	"soldier_blackbox",
	"soldier_buff",
	"soldier_burstfire",
	"soldier_conch",
	"soldier_crit",
	"soldier_libertylauncher",
	"soldier_major_crits",
	"soldier_sergeant_crits",
	"soldier_spammer",
	"special_blimp",
	"teleporter",
]);

/** Icons that TF2 draws with the picture of another one. */
const SAME_AS: Readonly<Record<string, string>> = {
	scout_jumping_g: "scout_jumping",
	scout_stun_giant_armored: "scout_stun_armored",
};
const VARIANT = /_(?:crit|giant)$/;

/**
 * The picture TF2 has for a ClassIcon; undefined for a plain class and for an
 * icon that is not TF2's own.
 */
export function hudPicture(icon: string): string | undefined {
	const name = icon.trim().toLowerCase();
	if (PICTURES.has(name)) {
		return name;
	}
	const base = SAME_AS[name] ?? name.replace(VARIANT, "");
	return PICTURES.has(base) ? base : undefined;
}

/**
 * The ClassIcon of the robots in robot_standard.pop and robot_giant.pop, by
 * template name without its T_TFBot_. One that is not here has its class.
 */
const STOCK_ICONS: Readonly<Record<string, string>> = {
	chief_demo_atomic: "demo_bomber",
	chief_gauntlet: "heavy_chief",
	chief_heavyweapons_healonkill: "heavy_deflector_healonkill",
	chief_soldier: "soldier_sergeant_crits",
	chief_soldier_atomic: "soldier_sergeant_crits",
	chief_soldier_extended_concheror: "soldier_conch",
	chief_soldier_rocketpush: "soldier_libertylauncher",
	chief_soldier_slowcrit: "soldier_major_crits",
	chief_tavish: "demoknight",
	demo_burst: "demo_burst",
	demoman_knight: "demoknight",
	demoman_samurai: "demoknight_samurai",
	giant_boxing_heavy: "heavy_champ",
	giant_demo_burst: "demo_burst",
	giant_demoman_princetavish: "demoknight",
	giant_heavyweapons_deflector: "heavy_deflector",
	giant_heavyweapons_healonkill: "heavy_deflector_healonkill",
	giant_heavyweapons_shotgun: "heavy_shotgun",
	giant_major_league: "scout_stun",
	giant_metalbeard: "demo_bomber",
	giant_pyro_flare_spammer: "pyro_flare",
	giant_pyro_flare_spammer_scorchshot: "pyro_flare",
	giant_scout_baseball: "scout_stun",
	giant_scout_baseball_armored: "scout_stun_armored",
	giant_scout_bonk: "scout_bonk",
	giant_scout_fan: "scout_fan",
	giant_scout_fast: "scout_giant_fast",
	giant_scout_jumping_sandman: "scout_jumping",
	giant_soldier_crit: "soldier_crit",
	giant_soldier_extended_battalion: "soldier_backup",
	giant_soldier_extended_buff_banner: "soldier_buff",
	giant_soldier_extended_concheror: "soldier_conch",
	giant_soldier_rocketpush: "soldier_libertylauncher",
	giant_soldier_rocketshotgun: "soldier_blackbox",
	giant_soldier_slowbarrage: "soldier_barrage",
	giant_soldier_spammer: "soldier_spammer",
	giant_soldier_spammer_reload: "soldier_burstfire",
	heavy_ironfist_airblast: "heavy_steelfist",
	heavyweapons_fist: "heavy_steelfist",
	heavyweapons_gnome: "heavy_mittens",
	heavyweapons_heater: "heavy_heater",
	heavyweapons_heavyweight_champ: "heavy_champ",
	heavyweapons_heavyweight_champ_fast: "heavy_gru",
	heavyweapons_shotgun: "heavy_shotgun",
	medic: "medic_uber",
	medic_quickuber: "medic_uber",
	medic_slowrecharge: "medic_uber",
	pyro_flaregun: "pyro_flare",
	scorchshot: "pyro_flare",
	scorchshot_fastshot: "pyro_flare",
	scout_bonk: "scout_bonk",
	scout_fan: "scout_fan",
	scout_jumping_sandman: "scout_jumping",
	scout_melee: "scout_bat",
	scout_sandman: "scout_stun",
	scout_sandman_fastcharge: "scout_stun",
	scout_shortstop: "scout_shortstop",
	sentrybuster: "sentry_buster",
	sniper_huntsman: "sniper_bow",
	sniper_huntsman_spammer: "sniper_bow_multi",
	sniper_sydney_sleeper: "sniper_sydneysleeper",
	soldier_buff_banner: "soldier_buff",
	soldier_burstfire: "soldier_burstfire",
	soldier_extended_battalion: "soldier_backup",
	soldier_extended_buff_banner: "soldier_buff",
	soldier_extended_concheror: "soldier_conch",
	soldier_rocketpush: "soldier_libertylauncher",
	soldier_rocketshotgun: "soldier_blackbox",
};
const TEMPLATE_PREFIX = /^t_tf(?:gate)?bot_/;

/** The picture of a robot TF2 ships; undefined when it has its class's. */
export const stockPicture = (template: string): string | undefined =>
	STOCK_ICONS[template.trim().toLowerCase().replace(TEMPLATE_PREFIX, "")];
