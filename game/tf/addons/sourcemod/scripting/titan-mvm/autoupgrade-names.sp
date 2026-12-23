// titan-mvm: readable upgrade names and the packing of the auto-upgrade hint (titantf/titan#1327).
// Pure text rules, so tests/test-titan-mvm-autoupgrade.sp includes this file on its own. Needs <sourcemod>.
//
// TF2 names an upgrade by its attribute ("dmg taken from bullets reduced"). The !upgrades menu and the
// auto-upgrade hint show the name below instead. An attribute without one shows as it is, in lower case
// and without underscores. The log lines keep the attribute.

#define AUTO_NAME_LEN 48
#define AUTO_HINT_LEN 240  // TF2 drops a hint message above 255 bytes
#define AUTO_HINT_LINE 44  // characters on a line
#define AUTO_HINT_LINES 3  // lines of upgrades on a page

// Attribute, name.
static const char s_AutoNames[][] =
{
	"dmg taken from bullets reduced", "bullet resistance",
	"dmg taken from blast reduced", "blast resistance",
	"dmg taken from fire reduced", "fire resistance",
	"dmg taken from crit reduced", "crit resistance",
	"dmg from ranged reduced", "ranged resistance",
	"damage force reduction", "knockback resistance",
	"health regen", "health regen",
	"ammo regen", "ammo regen",
	"metal regen", "metal regen",
	"move speed bonus", "move speed",
	"increased jump height", "jump height",
	"air dash count", "extra jumps",
	"max health additive bonus", "max health",
	"health from healers increased", "healing from Medics",
	"health from packs increased", "health from packs",
	"drop health pack on kill", "health pack on kill",
	"heal on kill", "health on kill",
	"restore health on kill", "health restored on kill",
	"cannot be backstabbed", "backstab shield",
	"mod see enemy health", "see enemy health",
	"deploy time decreased", "weapon switch speed",
	"damage bonus", "damage",
	"damage bonus HIDDEN", "extra damage",
	"damage bonus vs burning", "damage to burning robots",
	"damage bonus while disguised", "damage while disguised",
	"damage bonus bullet vs sentry target", "damage to the sentry's target",
	"dmg pierces resists absorbs", "resistance piercing",
	"fire rate bonus", "firing speed",
	"fire rate bonus with reduced health", "firing speed at low health",
	"melee attack rate bonus", "melee attack speed",
	"melee range multiplier", "melee range",
	"faster reload rate", "reload speed",
	"reload time decreased while healed", "reload speed while healed",
	"clip size bonus upgrade", "clip size",
	"clip size upgrade atomic", "rocket clip size",
	"bullets per shot bonus", "bullets per shot",
	"weapon spread bonus", "accuracy",
	"Blast radius increased", "blast radius",
	"Projectile speed increased", "projectile speed",
	"projectile penetration", "projectile penetration",
	"projectile penetration heavy", "bullet penetration",
	"attack projectiles", "destroy projectiles",
	"armor piercing", "armor piercing",
	"maxammo primary increased", "primary ammo",
	"maxammo secondary increased", "secondary ammo",
	"maxammo grenades1 increased", "ball and cleaver ammo",
	"maxammo metal increased", "metal capacity",
	"max pipebombs increased", "stickybombs out",
	"heal on hit for rapidfire", "health on hit",
	"critboost", "crit canteen",
	"critboost on kill", "crits on kill",
	"minicritboost on kill", "mini-crits on kill",
	"minicrit vs burning player", "mini-crits on burning robots",
	"mod mini-crit airborne", "mini-crits on airborne robots",
	"mod crit while airborne", "crits while airborne",
	"closerange backattack minicrits", "mini-crits from behind",
	"powerup max charges", "canteen capacity",
	"canteen specialist", "canteen specialist",
	"effect bar recharge rate increased", "recharge speed",
	"mult_item_meter_charge_rate", "meter charge speed",
	"applies snare effect", "slow on hit",
	"slow enemy on hit major", "slow robots on hit",
	"mark for death", "mark for death",
	"mad milk syringes", "Mad Milk syringes",
	"jarate duration", "Jarate duration",
	"bleeding duration", "bleed duration",
	"speed_boost_on_kill", "speed boost on kill",
	"kill refills meter", "kills refill the meter",
	"increase buff duration", "banner duration",
	"rocket jump damage reduction", "rocket jump resistance",
	"rocketjump attackrate bonus", "firing speed while rocket jumping",
	"rocket specialist", "rocket specialist",
	"generate rage on damage", "knockback rage",
	"generate rage on heal", "projectile shield",
	"stickybomb charge rate", "sticky charge speed",
	"stickybomb_charge_damage_increase", "sticky charge damage",
	"sticky arm time bonus", "sticky arm speed",
	"charge time increased", "charge duration",
	"charge recharge rate increased", "charge recharge speed",
	"charge impact damage increased", "charge impact damage",
	"mult charge turn control", "charge turn control",
	"weapon burn dmg increased", "burn damage",
	"weapon burn time increased", "burn duration",
	"flame life bonus", "flame range",
	"airblast pushback scale", "airblast force",
	"airblast cost decreased", "cheaper airblast",
	"mult airblast refire time", "airblast speed",
	"deflection size multiplier", "airblast size",
	"extinguish restores health", "health for extinguishing",
	"explode_on_ignite", "explode on ignite",
	"thermal_thruster_air_launch", "jetpack air launch",
	"falling_impact_radius_stun", "landing stun",
	"minigun spinup time decreased", "minigun spin-up speed",
	"spunup_push_force_immunity", "knockback immunity while spun up",
	"spunup_damage_resistance", "resistance while spun up",
	"ring of fire while aiming", "ring of fire",
	"aiming movespeed increased", "move speed while aiming",
	"aiming knockback resistance", "knockback resistance while aiming",
	"aiming no flinch", "no flinching while aiming",
	"SRifle Charge rate increased", "rifle charge speed",
	"sniper full charge damage bonus", "full charge damage",
	"headshot damage increase", "headshot damage",
	"explosive sniper shot", "explosive headshot",
	"heal rate bonus", "heal speed",
	"healing mastery", "healing mastery",
	"overheal expert", "overheal expert",
	"uber duration bonus", "Uber duration",
	"ubercharge rate bonus", "Uber charge speed",
	"ubercharge rate bonus for healer", "Uber charge speed",
	"add uber charge on hit", "Uber on hit",
	"preserve ubercharge", "Uber kept on death",
	"mod medic healed damage bonus", "damage while healed",
	"enables aoe heal", "area healing",
	"sapper damage bonus", "sapper damage",
	"sapper health bonus", "sapper health",
	"robo sapper", "robot sapper",
	"add cloak on hit", "cloak on hit",
	"cloak consume rate decreased", "cloak duration",
	"engy sentry damage bonus", "sentry damage",
	"engy sentry fire rate increased", "sentry firing speed",
	"engy sentry radius increased", "sentry range",
	"engy disposable sentries", "disposable sentry",
	"engy dispenser radius increased", "dispenser range",
	"engy building health bonus", "building health",
	"building instant upgrade", "instant building canteen",
	"building cost reduction", "cheaper buildings",
	"build rate bonus", "build speed",
	"Repair rate increased", "repair speed",
	"bidirectional teleport", "two-way teleporters",
	"recall", "recall canteen",
	"refill_ammo", "ammo canteen",
	"ubercharge", "Uber canteen"
};

/** The name players read for an upgrade attribute. */
void AutoName_Of(const char[] attr, char[] out, int size)
{
	for (int i = 0; i + 1 < sizeof(s_AutoNames); i += 2)
	{
		if (StrEqual(s_AutoNames[i], attr, false))
		{
			strcopy(out, size, s_AutoNames[i + 1]);
			return;
		}
	}
	strcopy(out, size, attr);
	for (int i = 0; out[i] != '\0'; i++)
	{
		out[i] = out[i] == '_' ? ' ' : CharToLower(out[i]);
	}
}

/**
 * Adds one part ("damage x4") to a page of the hint, after a comma, on a new line when it does not fit
 * on this one. `line` is the length of the last line and `lines` how many the page has, both 0 on an
 * empty page. False when the page is full: the part goes on the next page, so it is never cut.
 */
bool AutoHint_Add(char[] page, int size, const char[] part, int &line, int &lines)
{
	int len = strlen(part);
	if (lines == 0)
	{
		strcopy(page, size, part);
		line = len;
		lines = 1;
		return true;
	}
	bool wrap = line + 2 + len > AUTO_HINT_LINE;
	if ((wrap && lines >= AUTO_HINT_LINES) || strlen(page) + 2 + len >= size)
	{
		return false;
	}
	StrCat(page, size, wrap ? ",\n" : ", ");
	StrCat(page, size, part);
	line = wrap ? len : line + 2 + len;
	lines += wrap ? 1 : 0;
	return true;
}
