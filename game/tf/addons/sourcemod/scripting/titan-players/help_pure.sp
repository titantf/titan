// titan-players: the pure half of !help: the credit of the stat-multiplier mods
// (TF2x10, TF2x1000) and the pages of All commands. The texts of the other screens
// and what each mode shows are in help_text.sp (#1562). The credit is shown once, under
// !help > This server > "Who made x10" / "Who made x1000". The mods used to
// repeat it in chat every 5.5 minutes together with an ad for another
// community's Steam group (/x10group, /x1000group); both are gone (#923).
// No game calls here, so tests/test-titan-players.sp can include it.

#define HELP_MOD_LEN 8
#define HELP_CREDIT_LEN 256

/** Each mod's `<mode>` tag and the cvar its plugin creates (tf2x10.sp, tf2x1000.sp). */
static const char g_sHelpModModes[][] = { "x1000", "x10" };
static const char g_sHelpModCvars[][] = { "tf2x1000_enabled", "tf2x10_enabled" };

/** Number of stat-multiplier mods with a credit. */
int Help_ModCount()
{
	return sizeof(g_sHelpModModes);
}

/** Mode tag and enable cvar of mod `index` (0 .. Help_ModCount() - 1). */
void Help_ModAt(int index, char[] mode, int modeLen, char[] cvar, int cvarLen)
{
	strcopy(mode, modeLen, g_sHelpModModes[index]);
	strcopy(cvar, cvarLen, g_sHelpModCvars[index]);
}

/**
 * The credit line of mod `mode` ("x10" or "x1000"), from the authors named
 * in the plugins' headers. False (and an empty line) for any other mode.
 */
bool Help_ModCredit(const char[] mode, char[] line, int maxlen)
{
	line[0] = '\0';
	if (!StrEqual(mode, "x10") && !StrEqual(mode, "x1000"))
	{
		return false;
	}
	Format(line, maxlen, "%s is the TF2%s mod: configs by UltiMario and Mr. Blue, plugin by Wliu, based on Isatis's and InvisGhost's code.", mode, mode);
	return true;
}

/** The parts of !help > All commands, in page order (Next goes from one to the next). */
#define HELP_SECTION_KEY 0
#define HELP_SECTION_FUN 1
#define HELP_SECTION_SERVER 2
#define HELP_SECTION_PLUS 3
#define HELP_SECTION_ALL 4
#define HELP_SECTIONS 5

static const char g_sHelpSections[][] = { "Key", "Fun", "Server", "Titan+", "Full list" };

/**
 * The commands of !help > All commands, in menu order: the part each one is
 * in, what picking it does and its line. "cmd:<command>" runs the command (it
 * opens its own menu); "run:<command>" runs it and keeps the page on screen
 * (it answers in chat). The menu leaves out a command that no loaded plugin
 * registers, so a server without a plugin shows no dead line. A line has room
 * for TITAN_MENU_WIDTH (32) characters. The Key rows are also the "New
 * players" table of apps/fumadocs/content/docs/commands.mdx
 * (scripts/game/help-keys.test.ts).
 */
static const int g_iHelpItemSection[] =
{
	HELP_SECTION_KEY, HELP_SECTION_KEY, HELP_SECTION_KEY, HELP_SECTION_KEY, HELP_SECTION_KEY, HELP_SECTION_KEY, HELP_SECTION_KEY,
	HELP_SECTION_FUN, HELP_SECTION_FUN, HELP_SECTION_FUN, HELP_SECTION_FUN, HELP_SECTION_FUN, HELP_SECTION_FUN, HELP_SECTION_FUN,
	HELP_SECTION_FUN, HELP_SECTION_FUN, HELP_SECTION_FUN, HELP_SECTION_FUN, HELP_SECTION_FUN, HELP_SECTION_FUN, HELP_SECTION_FUN,
	HELP_SECTION_FUN,
	HELP_SECTION_SERVER, HELP_SECTION_SERVER, HELP_SECTION_SERVER, HELP_SECTION_SERVER, HELP_SECTION_SERVER, HELP_SECTION_SERVER,
	HELP_SECTION_SERVER, HELP_SECTION_SERVER, HELP_SECTION_SERVER, HELP_SECTION_SERVER, HELP_SECTION_SERVER, HELP_SECTION_SERVER,
	HELP_SECTION_SERVER,
	HELP_SECTION_PLUS, HELP_SECTION_PLUS, HELP_SECTION_PLUS, HELP_SECTION_PLUS, HELP_SECTION_PLUS, HELP_SECTION_PLUS, HELP_SECTION_PLUS
};

static const char g_sHelpItemActions[][] =
{
	// Key
	"cmd:sm_hop", "cmd:sm_motd", "run:sm_rtv", "cmd:sm_nominate", "cmd:sm_settings", "cmd:sm_report", "run:sm_tp",
	// Fun
	"cmd:sm_taunt", "cmd:sm_pose", "cmd:sm_skin", "cmd:sm_voice", "cmd:sm_pitch", "cmd:sm_pets", "cmd:sm_trail",
	"run:sm_robot", "run:sm_zombie", "run:sm_smug", "cmd:sm_buildinghats", "cmd:sm_footprints", "cmd:sm_glow", "cmd:sm_sheen",
	"cmd:sm_ks",
	// Server
	"cmd:sm_today", "cmd:sm_loadout", "cmd:sm_shop", "cmd:sm_inv", "run:sm_search", "cmd:sm_chest", "cmd:sm_consumables",
	"run:sm_xp", "cmd:sm_levels", "cmd:sm_arcade", "cmd:sm_contracts", "cmd:sm_quests", "cmd:sm_missions",
	// Titan+
	"run:sm_tag", "run:sm_tcolor", "cmd:sm_ctrail", "cmd:sm_lost", "run:sm_resizeme", "cmd:sm_ragdoll", "cmd:sm_plus"
};

static const char g_sHelpItemLabels[][] =
{
	// Key
	"!servers / !hop: Switch server", "!motd: Show the server message", "!rtv: Vote to change the map",
	"!nominate: Suggest the next map", "!settings: Your settings", "!report: Report a bug", "!tp / !fp: Third / first person",
	// Fun
	"!taunt: Taunt menu", "!pose: Freeze a taunt pose", "!skin: Change your model", "!voice: Voice line menu",
	"!pitch: Change your voice pitch", "!pets: Get a pet", "!trail: Pick a trail", "!robot: Become a robot",
	"!zombie: Zombie skin", "!smug: Smug dance", "!buildinghats: Hats on buildings", "!footprints: Footprint effects",
	"!glow: Glow outline", "!sheen: Weapon sheen", "!ks: Killstreak effect",
	// Server
	"!today: What's on today", "!loadout: Your loadout", "!shop: Item shop", "!inv: Your backpack",
	"!search: Search your backpack", "!chest: Open your chests", "!consumables: Your consumables",
	"!xp: Your rank and level", "!levels: Level rewards table", "!arcade: Casino and minigames",
	"!contracts: Goals with rewards", "!quests: Your daily contracts", "!missions: MvM missions",
	// Titan+
	"!tag: Custom chat tag", "!tcolor: Chat tag colour", "!ctrail: Custom trail", "!lost: Lost trails",
	"!resizeme: Resize yourself", "!ragdoll: How your kills fall", "!plus: Get Titan+"
};

/** Name of part `section` (0 .. HELP_SECTIONS - 1): "Key". */
void Help_SectionName(int section, char[] name, int maxlen)
{
	strcopy(name, maxlen, g_sHelpSections[section]);
}

/** Number of commands over all parts. */
int Help_CommandCount()
{
	return sizeof(g_sHelpItemActions);
}

/** Part, action ("cmd:sm_shop") and line of command `index` (0 .. Help_CommandCount() - 1). */
int Help_CommandAt(int index, char[] action, int actionLen, char[] label, int labelLen)
{
	strcopy(action, actionLen, g_sHelpItemActions[index]);
	strcopy(label, labelLen, g_sHelpItemLabels[index]);
	return g_iHelpItemSection[index];
}
