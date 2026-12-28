// What a robot looks like in the Mission Maker (#1303): its class, whether it
// is a giant and what to call it, read from the class, the template or the
// name it has. Only for showing it: nothing here is written to the .pop.

import type { TfClass } from "@hype/contracts/tf2-creations/common";

import { hudPicture, stockPicture } from "./hud-pictures";
import { childText, isKey, type KvNode } from "./keyvalues";
import { BOT_CLASSES, type Bot, type BotClass, type Spawner } from "./mission";
import { numberOf } from "./numbers";

export const CLASS_IDS: Readonly<Record<BotClass, TfClass>> = {
	Demoman: "demoman",
	Engineer: "engineer",
	Heavyweapons: "heavy",
	Medic: "medic",
	Pyro: "pyro",
	Scout: "scout",
	Sniper: "sniper",
	Soldier: "soldier",
	Spy: "spy",
};

/** The class as players call it: a popfile's Heavyweapons is the Heavy. */
export const classLabel = (botClass: BotClass): string =>
	botClass === "Heavyweapons" ? "Heavy" : botClass;

const PREFIX = "T_TFBot_";

/**
 * The robots TF2 ships in robot_standard.pop and robot_giant.pop, by template
 * name without its T_TFBot_: those that the server's missions use from these
 * two files without a template of their own.
 */
const STOCK_ROBOTS: readonly string[] = [
	"Scout_Bonk",
	"Scout_FAN",
	"Scout_Jumping_Sandman",
	"Scout_Melee",
	"Scout_Sandman",
	"Scout_Sandman_FastCharge",
	"Scout_Scattergun_SlowFire",
	"Scout_Shortstop",
	"Giant_Scout",
	"Giant_Scout_Baseball",
	"Giant_Scout_Baseball_Armored",
	"Giant_Scout_Bonk",
	"Giant_Scout_FAN",
	"Giant_Scout_Fast",
	"Giant_Scout_Jumping_Sandman",
	"Soldier_Buff_Banner",
	"Soldier_BurstFire",
	"Soldier_Extended_Battalion",
	"Soldier_Extended_Buff_Banner",
	"Soldier_Extended_Concheror",
	"Soldier_RocketPush",
	"Soldier_RocketShotgun",
	"Giant_Soldier",
	"Giant_Soldier_Crit",
	"Giant_Soldier_Extended_Battalion",
	"Giant_Soldier_Extended_Buff_Banner",
	"Giant_Soldier_Extended_Concheror",
	"Giant_Soldier_RocketPush",
	"Giant_Soldier_RocketShotgun",
	"Giant_Soldier_SlowBarrage",
	"Giant_Soldier_Spammer",
	"Giant_Soldier_Spammer_Reload",
	"Pyro",
	"Pyro_Flaregun",
	"ScorchShot",
	"ScorchShot_FastShot",
	"Giant_Pyro",
	"Giant_Pyro_Flare_Spammer",
	"Giant_Pyro_Pusher",
	"Demo_Burst",
	"Demoman",
	"Demoman_Knight",
	"Demoman_Samurai",
	"SentryBuster",
	"Giant_DemoMan_PrinceTavish",
	"Giant_Demo_Burst",
	"Giant_Demo_RapidFire",
	"Giant_Demoman",
	"Heavy_IronFist_Airblast",
	"Heavyweapons_Fist",
	"Heavyweapons_Gnome",
	"Heavyweapons_Heater",
	"Heavyweapons_Heavyweight_Champ",
	"Heavyweapons_Heavyweight_Champ_Fast",
	"Heavyweapons_Shotgun",
	"Giant_Boxing_Heavy",
	"Giant_Heavyweapons",
	"Giant_Heavyweapons_Deflector",
	"Giant_Heavyweapons_Shotgun",
	"Engineer_Sentry_Battle",
	"Engineer_Sentry_Battle_TeleIn",
	"Engineer_Sentry_Tele_Battle",
	"Engineer_Sentry_Teleporter",
	"Medic",
	"Medic_BigHeal",
	"Medic_QuickFix",
	"Medic_QuickUber",
	"Medic_SlowRecharge",
	"Giant_Medic",
	"Giant_Medic_Regen",
	"Sniper",
	"Sniper_Huntsman",
	"Sniper_Huntsman_Spammer",
	"Sniper_Razorback",
	"Sniper_Sydney_Sleeper",
	"Spy",
];

/** Giants whose name does not say so: both are a MiniBoss in Valve's files. */
const STOCK_GIANTS: ReadonlySet<string> = new Set([
	"heavyweapons_heater",
	"soldier_burstfire",
]);

interface ReadyRobot {
	botClass: BotClass;
	giant: boolean;
	/** The picture TF2 has for it, when it is not its class's. */
	icon?: string;
	label: string;
	template: string;
}

/** The words of a template name that say its class. */
const CLASS_WORDS: readonly (readonly [RegExp, BotClass])[] = [
	[/demo(?:man)?|buster/i, "Demoman"],
	[/heavy(?:weapons)?|gauntlet/i, "Heavyweapons"],
	[/pyro|scorch/i, "Pyro"],
	[/soldier/i, "Soldier"],
	[/scout/i, "Scout"],
	[/engineer/i, "Engineer"],
	[/medic/i, "Medic"],
	[/sniper/i, "Sniper"],
	[/spy/i, "Spy"],
];

const CLASS_WORD =
	/^(?:demoman|demo|heavyweapons|heavy|pyro|soldier|scout|engineer|medic|sniper|spy)$/i;
const GIANT_WORD = /giant|chief/i;
const GIANT_PART = /^giant$/i;
const BUSTER_WORD = /buster/i;
const CAMEL = /([a-z])([A-Z])/g;
const TEMPLATE_PREFIX = /^T_TF(?:Gate)?Bot_/i;
const WORDS: Readonly<Record<string, string>> = {
	FAN: "Force-A-Nature",
	Tele: "Teleporter",
	TeleIn: "Teleporter Entrance",
};

/** Whether a template's name says that it is a giant. */
const isGiantName = (template: string): boolean =>
	GIANT_WORD.test(template) ||
	STOCK_GIANTS.has(template.replace(TEMPLATE_PREFIX, "").toLowerCase());

/** "Giant_Soldier_RocketPush" to "Giant Soldier: Rocket Push". */
function templateLabel(template: string): string {
	const parts = template.replace(TEMPLATE_PREFIX, "").split("_");
	const botClass = guessClass(template);
	const rest = parts
		.filter((part) => part && !CLASS_WORD.test(part) && !GIANT_PART.test(part))
		.map((part) => WORDS[part] ?? part.replace(CAMEL, "$1 $2"))
		.join(" ");
	if (BUSTER_WORD.test(template) || !botClass) {
		return rest;
	}
	const giant =
		parts.some((part) => GIANT_PART.test(part)) ||
		STOCK_GIANTS.has(parts.join("_").toLowerCase());
	const name = `${giant ? "Giant " : ""}${classLabel(botClass)}`;
	return rest ? `${name}: ${rest}` : name;
}

function guessClass(name: string): BotClass | null {
	return CLASS_WORDS.find(([words]) => words.test(name))?.[1] ?? null;
}

/** The robots TF2 ships, ready to send. */
export const READY_ROBOTS: readonly ReadyRobot[] = STOCK_ROBOTS.flatMap(
	(name) => {
		const template = `${PREFIX}${name}`;
		const botClass = guessClass(template);
		return botClass
			? [
					{
						botClass,
						giant: isGiantName(name),
						icon: stockPicture(name),
						label: templateLabel(template),
						template,
					},
				]
			: [];
	}
);

const READY = new Map(
	READY_ROBOTS.map((robot) => [robot.template.toLowerCase(), robot])
);

/** The mission's own template of this name. */
const ownTemplate = (name: string, templates: readonly KvNode[]) =>
	templates.find((node) => name && isKey(node, name));

/**
 * The class of a robot: its own, else the one its template sets (the
 * mission's templates first), else the one the template's name says.
 */
export function classOf(
	bot: Bot,
	templates: readonly KvNode[] = []
): BotClass | null {
	if (bot.botClass) {
		return bot.botClass;
	}
	const own = ownTemplate(bot.template.trim(), templates)?.value;
	const named = Array.isArray(own) ? childText(own, "Class").toLowerCase() : "";
	return (
		BOT_CLASSES.find((entry) => entry.toLowerCase() === named) ??
		guessClass(bot.template) ??
		guessClass(bot.classIcon)
	);
}

/**
 * The picture a template gives: its own ClassIcon, else that of the template
 * it is made from, the mission's templates first.
 */
function templatePicture(
	name: string,
	templates: readonly KvNode[]
): string | undefined {
	const own = ownTemplate(name, templates);
	if (!Array.isArray(own?.value)) {
		return stockPicture(name);
	}
	const icon = childText(own.value, "ClassIcon");
	return icon
		? hudPicture(icon)
		: templatePicture(
				childText(own.value, "Template").trim(),
				templates.filter((node) => node !== own)
			);
}

/** The picture TF2 has for a robot; undefined when it is its class's. */
const pictureOf = (bot: Bot, templates: readonly KvNode[]) =>
	bot.classIcon.trim()
		? hudPicture(bot.classIcon)
		: templatePicture(bot.template.trim(), templates);

/** Valve's biggest normal robot, the Steel Gauntlet; its giants are 1.75. */
const NORMAL_SCALE = 1.5;

const isBig = (scale: string): boolean => (numberOf(scale) ?? 0) > NORMAL_SCALE;

/**
 * Whether a template makes a giant: by its name, or by what it or the template
 * it is made from sets, the mission's templates first.
 */
function isGiantTemplate(name: string, templates: readonly KvNode[]): boolean {
	const own = ownTemplate(name, templates);
	if (!Array.isArray(own?.value)) {
		return isGiantName(name);
	}
	return (
		GIANT_WORD.test(name) ||
		isBig(childText(own.value, "Scale")) ||
		own.value.some(
			({ key, value }) =>
				key.toLowerCase() === "attributes" &&
				typeof value === "string" &&
				value.toLowerCase() === "miniboss"
		) ||
		isGiantTemplate(
			childText(own.value, "Template").trim(),
			templates.filter((node) => node !== own)
		)
	);
}

const isGiant = (bot: Bot, templates: readonly KvNode[] = []): boolean =>
	bot.attributes.includes("MiniBoss") ||
	isBig(bot.scale) ||
	GIANT_WORD.test(bot.classIcon) ||
	isGiantTemplate(bot.template.trim(), templates);

/** What to call a robot: its name, its template or its class. */
export function robotLabel(bot: Bot): string {
	const name = bot.name.trim();
	if (name) {
		return name;
	}
	const template = bot.template.trim();
	if (template) {
		return (
			READY.get(template.toLowerCase())?.label ||
			templateLabel(template) ||
			template
		);
	}
	if (!bot.botClass) {
		return "Robot";
	}
	return `${isGiant(bot) ? "Giant " : ""}${classLabel(bot.botClass)}`;
}

/** The picture of one robot or tank of a squad. */
export interface RobotFace {
	giant: boolean;
	/** The game's picture of this very robot, when it is not its class's. */
	icon?: string;
	label: string;
	look: "buster" | "sentry" | "tank" | "unknown" | TfClass;
}

/** What a picture needs to know of a robot. */
export type FaceLook = Pick<RobotFace, "giant" | "icon" | "look">;

/** The same for two robots with the same picture. */
export const faceKey = ({ giant, icon, look }: FaceLook): string =>
	`${icon ?? look}:${giant}`;

export function faceOf(
	spawner: Exclude<Spawner, { kind: "raw" }>,
	templates: readonly KvNode[] = []
): RobotFace {
	if (spawner.kind === "tank") {
		return { giant: false, label: "Tank", look: "tank" };
	}
	const botClass = classOf(spawner, templates);
	const buster =
		BUSTER_WORD.test(spawner.template) || BUSTER_WORD.test(spawner.classIcon);
	const known = botClass ? CLASS_IDS[botClass] : "unknown";
	return {
		// Every Sentry Buster is a MiniBoss: its own picture says enough.
		giant: isGiant(spawner, buster ? [] : templates),
		icon: pictureOf(spawner, templates),
		label: robotLabel(spawner),
		look: buster ? "buster" : known,
	};
}
