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
#define HELP_SECTION_PLAY 1
#define HELP_SECTION_FUN 2
#define HELP_SECTION_SERVER 3
#define HELP_SECTION_MVM 4
#define HELP_SECTION_PLUS 5
#define HELP_SECTION_ALL 6
#define HELP_SECTIONS 7

static const char g_sHelpSections[][] = { "Key", "Play", "Fun", "Server", "MvM", "Titan+", "Full list" };

/**
 * The commands of !help > All commands, in menu order: the part each one is
 * in, what picking it does and its line. "cmd:<command>" runs the command (it
 * opens its own menu); "run:<command>" runs it and draws the page again, over
 * any menu the command opened (only for one that answers in chat). The menu
 * leaves out a command that no loaded plugin registers, so a server without a
 * plugin shows no dead line. A line has room for TITAN_MENU_WIDTH (32)
 * characters. The Key rows are also the "New
 * players" table of apps/fumadocs/content/docs/commands.mdx
 * (scripts/game/help-keys.test.ts).
 */
static const int g_iHelpItemSection[] =
{
	HELP_SECTION_KEY, HELP_SECTION_KEY, HELP_SECTION_KEY, HELP_SECTION_KEY, HELP_SECTION_KEY, HELP_SECTION_KEY, HELP_SECTION_KEY,
	HELP_SECTION_PLAY, HELP_SECTION_PLAY, HELP_SECTION_PLAY, HELP_SECTION_PLAY, HELP_SECTION_PLAY, HELP_SECTION_PLAY, HELP_SECTION_PLAY,
	HELP_SECTION_PLAY, HELP_SECTION_PLAY, HELP_SECTION_PLAY, HELP_SECTION_PLAY, HELP_SECTION_PLAY, HELP_SECTION_PLAY, HELP_SECTION_PLAY,
	HELP_SECTION_PLAY, HELP_SECTION_PLAY, HELP_SECTION_PLAY, HELP_SECTION_PLAY, HELP_SECTION_PLAY, HELP_SECTION_PLAY, HELP_SECTION_PLAY,
	HELP_SECTION_FUN, HELP_SECTION_FUN, HELP_SECTION_FUN, HELP_SECTION_FUN, HELP_SECTION_FUN, HELP_SECTION_FUN, HELP_SECTION_FUN,
	HELP_SECTION_FUN, HELP_SECTION_FUN, HELP_SECTION_FUN, HELP_SECTION_FUN, HELP_SECTION_FUN, HELP_SECTION_FUN, HELP_SECTION_FUN,
	HELP_SECTION_FUN, HELP_SECTION_FUN, HELP_SECTION_FUN, HELP_SECTION_FUN, HELP_SECTION_FUN, HELP_SECTION_FUN, HELP_SECTION_FUN,
	HELP_SECTION_FUN, HELP_SECTION_FUN, HELP_SECTION_FUN, HELP_SECTION_FUN, HELP_SECTION_FUN, HELP_SECTION_FUN, HELP_SECTION_FUN,
	HELP_SECTION_FUN,
	HELP_SECTION_SERVER, HELP_SECTION_SERVER, HELP_SECTION_SERVER, HELP_SECTION_SERVER, HELP_SECTION_SERVER, HELP_SECTION_SERVER, HELP_SECTION_SERVER,
	HELP_SECTION_SERVER, HELP_SECTION_SERVER, HELP_SECTION_SERVER, HELP_SECTION_SERVER, HELP_SECTION_SERVER, HELP_SECTION_SERVER, HELP_SECTION_SERVER,
	HELP_SECTION_SERVER, HELP_SECTION_SERVER, HELP_SECTION_SERVER, HELP_SECTION_SERVER, HELP_SECTION_SERVER, HELP_SECTION_SERVER, HELP_SECTION_SERVER,
	HELP_SECTION_SERVER, HELP_SECTION_SERVER, HELP_SECTION_SERVER, HELP_SECTION_SERVER, HELP_SECTION_SERVER, HELP_SECTION_SERVER,
	HELP_SECTION_MVM, HELP_SECTION_MVM, HELP_SECTION_MVM, HELP_SECTION_MVM, HELP_SECTION_MVM, HELP_SECTION_MVM, HELP_SECTION_MVM,
	HELP_SECTION_MVM, HELP_SECTION_MVM, HELP_SECTION_MVM, HELP_SECTION_MVM, HELP_SECTION_MVM, HELP_SECTION_MVM, HELP_SECTION_MVM,
	HELP_SECTION_PLUS, HELP_SECTION_PLUS, HELP_SECTION_PLUS, HELP_SECTION_PLUS, HELP_SECTION_PLUS, HELP_SECTION_PLUS, HELP_SECTION_PLUS,
	HELP_SECTION_PLUS, HELP_SECTION_PLUS, HELP_SECTION_PLUS, HELP_SECTION_PLUS
};

static const char g_sHelpItemActions[][] =
{
	// Key
	"cmd:sm_hop", "cmd:sm_motd", "run:sm_rtv", "cmd:sm_nominate", "cmd:sm_settings", "cmd:sm_report", "run:sm_tp",
	// Play
	"cmd:sm_today", "cmd:sm_contracts", "cmd:sm_quests", "cmd:sm_challenges", "cmd:sm_battlepass", "cmd:sm_events", "cmd:sm_farm",
	"run:sm_xp", "cmd:sm_levels", "cmd:sm_rebirth", "cmd:sm_lb", "cmd:sm_toptime", "cmd:sm_around", "run:sm_nr",
	"cmd:sm_arcade", "cmd:sm_coinflip", "cmd:sm_jackpot", "cmd:sm_towers", "cmd:sm_bounties", "cmd:sm_raids", "cmd:sm_votes",
	// Fun
	"cmd:sm_taunt", "cmd:sm_pose", "cmd:sm_skin", "cmd:sm_voice", "cmd:sm_pitch", "cmd:sm_pets", "cmd:sm_trail",
	"cmd:sm_lost", "run:sm_robot", "run:sm_zombie", "run:sm_smug", "cmd:sm_buildinghats", "cmd:sm_footprints", "cmd:sm_glow",
	"cmd:sm_sheen", "cmd:sm_ks", "cmd:sm_emote", "run:sm_bodycolor", "cmd:sm_bubbles", "cmd:sm_couple", "cmd:sm_sounds",
	"cmd:sm_radio", "run:sm_music", "run:sm_volume", "run:sm_effects", "run:sm_snow", "run:sm_fov", "run:sm_bhop",
	"run:sm_rtd",
	// Server
	"cmd:sm_loadout", "cmd:sm_shop", "cmd:sm_inv", "cmd:sm_search", "cmd:sm_chest", "cmd:sm_consumables", "cmd:sm_preset",
	"cmd:sm_titles", "cmd:sm_store", "cmd:sm_outpost", "cmd:sm_offers", "run:sm_bal", "cmd:sm_exchange", "cmd:sm_profile", "cmd:sm_guild", "cmd:sm_invites",
	"cmd:sm_party", "cmd:sm_wants", "cmd:sm_pc", "cmd:sm_drrecords",
	"cmd:sm_pages", "cmd:sm_news", "run:sm_afk", "run:sm_seed", "run:sm_autoseed", "cmd:sm_rate", "run:sm_feedback",
	// MvM
	"cmd:sm_missions", "cmd:sm_records", "cmd:sm_upgrades", "cmd:sm_buffs", "cmd:sm_times", "cmd:sm_perk", "run:sm_perks",
	"cmd:sm_mvmc", "run:sm_chaos", "run:sm_hint", "run:sm_spell", "run:sm_spot", "run:sm_fastmode", "cmd:sm_mvmmod",
	// Titan+
	"run:sm_tag", "run:sm_tcolor", "cmd:sm_ctrail", "cmd:sm_resizeme", "cmd:sm_ragdoll", "cmd:sm_plus", "run:sm_pcolor",
	"run:sm_chatrainbow", "run:sm_ctc", "run:sm_hudcolor", "run:sm_propgun"
};

static const char g_sHelpItemLabels[][] =
{
	// Key
	"!servers / !hop: Switch server", "!motd: Show the server message", "!rtv: Vote to change the map",
	"!nominate: Suggest the next map", "!settings: Your settings", "!report: Report a bug",
	"!tp / !fp: Third / first person",
	// Play
	"!today: What's on today", "!contracts: Goals with rewards", "!quests: Your daily contracts",
	"!challenges: Campaign contracts", "!battlepass: Your battle pass", "!events: Events now and soon",
	"!farm: Plant, water and harvest", "!xp: Your rank and level", "!levels: Level rewards table",
	"!rebirth: Restart for more XP", "!lb [country]: Top players", "!toptime: Most time played",
	"!around: Players ranked near you", "!nr: Your rank in your country", "!arcade: Arcade and minigames",
	"!coinflip / !rps: Duel a player", "!jackpot 25: Bet Lucky Coins", "!towers: Bet on a tower climb",
	"!bounties: Prices on players", "!raids: Raids in the next days", "!votes [name]: Community votes",
	// Fun
	"!taunt: Your 8 taunts", "!pose: Freeze a taunt pose", "!skin: Change your model",
	"!voice: Voice line menu", "!pitch: Change your voice pitch", "!pets: Your pets",
	"!trail: Pick a trail", "!lost: Unusual effects on you", "!robot: Become a robot",
	"!zombie: Zombie skin", "!smug: Smug dance", "!buildinghats: Hats on buildings",
	"!footprints: Footprint effects", "!glow: Glow outline", "!sheen: Weapon sheen",
	"!ks: Killstreak you spawn with", "!emote: Your emotes", "!bodycolor 255 0 0: Body colour",
	"!bubbles: Chat bubbles", "!couple: Marry a player", "!sounds: Sounds you can say",
	"!radio: Listen to the radio", "!music: Titan's music on or off", "!volume 50: Titan sound volume",
	"!effects: Show or hide effects", "!snow: Snow on or off", "!fov 90: Your field of view",
	"!bhop: Bunny hopping on or off", "!rtd: Roll for a random effect",
	// Server
	"!loadout [name]: Wear your items", "!shop: Item shop", "!inv: Your backpack",
	"!search: Search your backpack", "!chest: Open your chests", "!consumables: Your consumables",
	"!preset B: Switch loadout", "!titles: Pick your title", "!store: Everything you can buy",
	"!outpost: Trades of players", "!offers: Trades sent to you", "!bal: Your credits", "!exchange: Gems and credits",
	"!profile [name]: See a player", "!guild: See your guild", "!invites: Your guild invites",
	"!party: Play together", "!wants: Who wants to play what", "!pc: Chat of your party", "!drrecords: Fastest runners here", "!pages: Pages of our website",
	"!news: The latest updates", "!afk: Mark yourself away", "!seed: Call more players here",
	"!autoseed: Help fill servers", "!rate: Rate this map", "!feedback: Tell us about a map",
	// MvM
	"!missions: MvM missions", "!records: MvM records and stars", "!upgrades: Buy upgrades", "!buffs: Spend spare MvM cash", "!times: Wave times and records",
	"!perk: Pick your gauntlet perk", "!perks: Your gauntlet perks", "!mvmc: Bonus goals of this map", "!chaos: Vote for Chaos mode",
	"!hint: What to do next", "!spell: Cast the spell you hold", "!spot: Mark the nearest robots",
	"!fastmode: Vote for Fast mode", "!mvmmod: Vote for run modifiers",
	// Titan+
	"!tag: Custom chat tag", "!tcolor: Chat tag colour", "!ctrail: Custom trail",
	"!resizeme: Resize yourself", "!ragdoll: How your kills fall", "!plus: Titan+ and its perks",
	"!pcolor FF69B4: Prefix colour", "!chatrainbow: Rainbow chat", "!ctc FF69B4: Trail colour",
	"!hudcolor FF69B4: HUD colour", "!propgun: Launch props"
};

/**
 * False for a command that would only answer that it is not for this map, so All commands leaves it out.
 *
 * @param mvm       The map is Mann vs. Machine: elsewhere only the lists of records and times open.
 * @param special   One of the maps without perks, spells and run modifiers (titan-mvm, Mvm_IsSpecial).
 * @param zombie    A zombie mode, where the plugin gives the zombie skin itself.
 * @param deathrun  A Deathrun map: it has its own records (titan-deathrun, #4164), and !records opens them.
 */
bool Help_CommandFits(int section, const char[] command, bool mvm, bool special, bool zombie, bool deathrun = false)
{
	if (StrEqual(command, "sm_drrecords"))
	{
		return deathrun;
	}
	if (section != HELP_SECTION_MVM)
	{
		return !zombie || !StrEqual(command, "sm_zombie");
	}
	if (!mvm)
	{
		return (!deathrun && StrEqual(command, "sm_records")) || StrEqual(command, "sm_times");
	}
	return !special || !(StrEqual(command, "sm_perk") || StrEqual(command, "sm_perks") || StrEqual(command, "sm_spell")
		|| StrEqual(command, "sm_spot") || StrEqual(command, "sm_mvmmod"));
}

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
