// titan-players: the words of the !help screens (#1562): the hub, Start here
// for each game mode, and the lines of every other page. help_guide.sp draws
// them and runs the actions. Written for somebody who has never heard of
// Titan: plain words, no price or drop rate (the bank and the shop show the
// current ones), and a line per screen that tells what a key does.
//
// TF2 shows at most 512 bytes of a menu, and a line has room for
// HELP_LINE_WIDTH characters (a numbered one for TITAN_MENU_WIDTH, 32).
// tests/test-titan-players.sp measures every screen below, so a longer text
// fails there and not in the game. No game calls here.

/** Visible characters of a line of text. */
#define HELP_LINE_WIDTH 44
#define HELP_LINE_LEN 96
#define HELP_LABEL_LEN 48
#define HELP_ACTION_LEN 64

/* ----------------------------------- hub ----------------------------------- */

enum
{
	HelpPage_Start = 0,
	HelpPage_Server,
	HelpPage_Upgrades,
	HelpPage_Earn,
	HelpPage_Friends,
	HelpPage_Trouble,
	HelpPage_Commands,
	HELP_PAGES
}

static const char g_sHelpPages[][] =
{
	"Start here", "This server", "Upgrades and loadout", "Earn and spend", "Play with friends", "Something's wrong", "All commands"
};
static const char g_sHelpPageNotes[][] =
{
	"What this is and what to do first", "Rules, maps and votes", "Your weapons, items and settings",
	"Levels, credits, contracts, shop", "Other servers, parties, trading", "Stuck, reports, contact staff",
	"What you can type in chat"
};

/** Name of page `page` and the line under it in the hub. */
void Help_PageText(int page, char[] name, int nameLen, char[] note, int noteLen)
{
	strcopy(name, nameLen, g_sHelpPages[page]);
	strcopy(note, noteLen, g_sHelpPageNotes[page]);
}

/* ---------------------------------- modes ---------------------------------- */

/** The modes with their own words. HelpMode_Mod: normal TF2 with the x10 or x1000 mod. */
enum
{
	HelpMode_Other = 0,
	HelpMode_Mvm,
	HelpMode_MachineAttacks,
	HelpMode_Teufort,
	HelpMode_Mod,
	HelpMode_Slender,
	HelpMode_Jump,
	HelpMode_Surf,
	HELP_MODES
}

/** File names of titan-modes (configs/titan/modes/<id>.ini). */
static const char g_sHelpModeIds[][] =
{
	"other", "mvm", "machine-attacks", "attack-on-teufort", "x1000", "slender-fortress", "jump", "combat-surf"
};

/** What the mode is, two lines. Other and Mod are filled in by Help_ModeLines. */
static const char g_sHelpModeFirst[][] =
{
	"You are playing %s on Titan,",
	"Mann vs. Machine: robots attack in waves.",
	"Machine Attacks: one team against robots,",
	"Attack on Teufort: robots attack the normal",
	"Normal Team Fortress 2, but every weapon",
	"Slender Fortress: find the pages in the dark",
	"Play Soldier or Demoman and use your own",
	"Hold A or D, towards the ramp, to slide."
};
static const char g_sHelpModeSecond[][] =
{
	"a group of TF2 servers open since 2015.",
	"Keep their bomb out of your base.",
	"a story told over many episodes.",
	"TF2 maps. You are all on one team.",
	"is %s times stronger.",
	"and get out before the monster gets you.",
	"blasts to jump through the map. No fighting.",
	"Let go of W and don't touch the ground."
};

/** Name of a mode in the logs. */
void Help_ModeId(int mode, char[] out, int maxlen)
{
	strcopy(out, maxlen, g_sHelpModeIds[mode]);
}

/**
 * Which words fit this server.
 *
 * @param id    What titan-modes detected ("" without it).
 * @param mvm   The game runs Mann vs. Machine.
 * @param mod   Tag of the stat mod that runs ("x10", "x1000"), "" for none.
 */
int Help_Mode(const char[] id, bool mvm, const char[] mod)
{
	int mode = HelpMode_Other;
	for (int i = 1; i < HELP_MODES; i++)
	{
		if (StrEqual(id, g_sHelpModeIds[i]))
		{
			mode = i;
		}
	}
	if (mvm && !Help_IsMvm(mode))
	{
		return HelpMode_Mvm;
	}
	if (mode == HelpMode_Mod || id[0] == '\0' || StrEqual(id, "x10"))
	{
		return mod[0] != '\0' ? HelpMode_Mod : HelpMode_Other;
	}
	return mode;
}

/** Modes where players buy upgrades with the robots' cash. */
bool Help_IsMvm(int mode)
{
	return mode == HelpMode_Mvm || mode == HelpMode_MachineAttacks || mode == HelpMode_Teufort;
}

/** The part of a game mode name after its last "|": "MvM x1000|MvM" is "MvM". */
void Help_PlainName(const char[] gamemode, char[] out, int maxlen)
{
	int from = FindCharInString(gamemode, '|', true) + 1;
	strcopy(out, maxlen, gamemode[from]);
}

#define HELP_MODE_LINES 3

/**
 * What this server is, in up to HELP_MODE_LINES lines. Returns how many.
 *
 * @param name   Plain name of the mode, used where the mode has no words of its own.
 */
int Help_ModeLines(int mode, const char[] name, const char[] mod, char[][] lines, int maxlen)
{
	// "x1000" is 1000 times.
	char times[HELP_MOD_LEN];
	strcopy(times, sizeof(times), mod);
	ReplaceString(times, sizeof(times), "x", "");
	strcopy(lines[0], maxlen, g_sHelpModeFirst[mode]);
	strcopy(lines[1], maxlen, g_sHelpModeSecond[mode]);
	if (mode == HelpMode_Mod)
	{
		Format(lines[1], maxlen, g_sHelpModeSecond[mode], times);
		strcopy(lines[2], maxlen, "Small bonuses turn into superpowers.");
		return 3;
	}
	if (mode == HelpMode_Other)
	{
		if (name[0] == '\0' || StrEqual(name, "Idle", false))
		{
			strcopy(lines[0], maxlen, "You are on Titan,");
		}
		else
		{
			Format(lines[0], maxlen, g_sHelpModeFirst[mode], name);
		}
	}
	if (times[0] == '\0')
	{
		return 2;
	}
	Format(lines[2], maxlen, "Weapons here are %s times stronger.", times);
	return 3;
}

/* -------------------------------- Start here ------------------------------- */

#define HELP_STEPS 3
#define HELP_START_TITLE "Press a number key:"
#define HELP_START_READY "Before a wave, press F4 when you are ready."
#define HELP_START_KEEP_1 "Levels, credits and items are saved to your"
#define HELP_START_KEEP_2 "Steam account, on every server."
// Instead of the two lines above, while a new player has First steps left (#2089).
#define HELP_START_FIRST_1 "Your First steps are on the right of your"
#define HELP_START_FIRST_2 "screen. Each one pays at once."

enum
{
	HelpStep_Upgrades = 0,
	HelpStep_Contracts,
	HelpStep_Servers,
	HelpStep_Shop,
	HelpStep_Rules,
	HelpStep_Screen
}

static const char g_sHelpStepLabels[][] =
{
	"Choose your upgrades", "See today's contracts", "Switch server", "Look in the shop", "How to play", "Set up your screen"
};
static const char g_sHelpStepNotes[][] =
{
	"Bought for you with the cash robots drop", "Small goals. Finish them for rewards", "All Titan servers, by game mode",
	"Buy items with credits, our game money", "The rules of this mode", "Field of view, HUD and sounds"
};
static const char g_sHelpStepActions[][] =
{
	"cmd:sm_upgradeorder", "cmd:sm_contracts", "cmd:sm_hop", "cmd:sm_shop", "cmd:sm_slhelp", "cmd:sm_settings"
};

/** Step `index` (0 .. HELP_STEPS - 1) of Start here in this mode. */
int Help_Step(int mode, int index)
{
	bool other = mode == HelpMode_Other || mode == HelpMode_Mod;
	if (index == HELP_STEPS - 1)
	{
		return HelpStep_Servers;
	}
	if (index == 1)
	{
		return other ? HelpStep_Shop : HelpStep_Contracts;
	}
	switch (mode)
	{
		case HelpMode_Slender: return HelpStep_Rules;
		case HelpMode_Jump, HelpMode_Surf: return HelpStep_Screen;
	}
	return other ? HelpStep_Contracts : HelpStep_Upgrades;
}

/** Words and action of a step. `autoBuy`: upgrades are bought for this player. */
void Help_StepText(int step, bool autoBuy, char[] label, int labelLen, char[] note, int noteLen, char[] action, int actionLen)
{
	strcopy(label, labelLen, g_sHelpStepLabels[step]);
	strcopy(note, noteLen, g_sHelpStepNotes[step]);
	strcopy(action, actionLen, g_sHelpStepActions[step]);
	if (step == HelpStep_Upgrades && !autoBuy)
	{
		strcopy(note, noteLen, "Auto-buy is off: use the upgrade station");
	}
}

/** "Press F4" is for the modes whose waves wait for the players. */
bool Help_HasReadyLine(int mode, bool fast)
{
	return !fast && Help_IsMvm(mode);
}

/* ------------------------------- other pages ------------------------------- */

enum
{
	HelpWhen_Always = 0,
	HelpWhen_Mvm,
	HelpWhen_Mod
}

/**
 * One numbered line. `label` may hold one %s: the mod's tag, or on / off for a
 * switch. `action` is what the key does (HelpGuide_Run); a command that no
 * plugin on this server registers leaves the line out.
 */
enum struct HelpItem
{
	int page;
	int when;
	char label[HELP_LABEL_LEN];
	char action[HELP_ACTION_LEN];
}

static HelpItem g_HelpItems[] =
{
	{ HelpPage_Server, HelpWhen_Always, "Read the rules", "cmd:sm_rules" },
	{ HelpPage_Server, HelpWhen_Mvm, "Vote for another mission", "cmd:sm_mission" },
	{ HelpPage_Server, HelpWhen_Always, "Vote to change the map", "cmd:sm_rtv" },
	{ HelpPage_Server, HelpWhen_Always, "Suggest a map or mode", "cmd:sm_nominate" },
	{ HelpPage_Server, HelpWhen_Always, "Maps on this server", "maps" },
	{ HelpPage_Server, HelpWhen_Always, "Weapons turned off here", "cmd:sm_weaponbans" },
	{ HelpPage_Server, HelpWhen_Mod, "Who made %s", "credit" },

	{ HelpPage_Upgrades, HelpWhen_Mvm, "Choose what is bought first", "cmd:sm_upgradeorder" },
	{ HelpPage_Upgrades, HelpWhen_Mvm, "Buy upgrades for me: %s", "run:sm_autoupgrade" },
	{ HelpPage_Upgrades, HelpWhen_Always, "Your Titan items: wear and use", "cmd:sm_loadout" },
	{ HelpPage_Upgrades, HelpWhen_Always, "Open chests from levelling up", "cmd:sm_chests" },
	{ HelpPage_Upgrades, HelpWhen_Always, "What drops where (website)", "docs:/docs/economy/where-to-get-it" },
	{ HelpPage_Upgrades, HelpWhen_Always, "Settings: view, HUD, sounds", "cmd:sm_settings" },

	{ HelpPage_Earn, HelpWhen_Always, "Contracts: goals with rewards", "cmd:sm_contracts" },
	{ HelpPage_Earn, HelpWhen_Always, "Shop: spend your credits", "cmd:sm_shop" },
	{ HelpPage_Earn, HelpWhen_Always, "Bank: credits, gems and keys", "cmd:sm_bank" },
	{ HelpPage_Earn, HelpWhen_Always, "Turn new gems into credits: %s", "convert" },
	{ HelpPage_Earn, HelpWhen_Always, "Your profile and rank", "profile" },
	{ HelpPage_Earn, HelpWhen_Always, "Your bonus XP right now", "cmd:sm_boosts" },
	{ HelpPage_Earn, HelpWhen_Always, "Titan+: extras for real money", "cmd:sm_plus" },

	{ HelpPage_Friends, HelpWhen_Always, "Switch server", "cmd:sm_hop" },
	{ HelpPage_Friends, HelpWhen_Always, "Your party and who wants to play", "cmd:sm_party" },
	{ HelpPage_Friends, HelpWhen_Always, "Your invites and messages", "run:sm_inbox" },
	{ HelpPage_Friends, HelpWhen_Always, "Trade offers sent to you", "cmd:sm_offers" },
	{ HelpPage_Friends, HelpWhen_Always, "Trade with a player here", "cmd:sm_to" },
	{ HelpPage_Friends, HelpWhen_Always, "Open or send a gift", "run:sm_gift" },
	{ HelpPage_Friends, HelpWhen_Always, "Our Discord chat", "discord" },

	{ HelpPage_Trouble, HelpWhen_Always, "I'm stuck watching, I can't play", "stuck" },
	{ HelpPage_Trouble, HelpWhen_Mod, "My weapons aren't %s anymore", "run:sm_fix" },
	{ HelpPage_Trouble, HelpWhen_Always, "In-game pages stay blank", "pages" },
	{ HelpPage_Trouble, HelpWhen_Always, "A page won't close", "close" },
	{ HelpPage_Trouble, HelpWhen_Always, "Report a player", "report" },
	{ HelpPage_Trouble, HelpWhen_Always, "Report a bug", "cmd:sm_report" },
	{ HelpPage_Trouble, HelpWhen_Always, "Contact staff", "cmd:sm_support" }
};

/** Number of lines of all pages together. */
int Help_ItemCount()
{
	return sizeof(g_HelpItems);
}

/** Line `index` when it belongs on `page` in this mode, with its %s still open. */
bool Help_ItemAt(int index, int page, bool mvm, bool mod, char[] label, int labelLen, char[] action, int actionLen)
{
	label[0] = '\0';
	action[0] = '\0';
	int when = g_HelpItems[index].when;
	if (g_HelpItems[index].page != page || (when == HelpWhen_Mvm && !mvm) || (when == HelpWhen_Mod && !mod))
	{
		return false;
	}
	strcopy(label, labelLen, g_HelpItems[index].label);
	strcopy(action, actionLen, g_HelpItems[index].action);
	return true;
}

/** The console command of a "cmd:" or "run:" action, "" for the others. */
void Help_ActionCommand(const char[] action, char[] out, int maxlen)
{
	out[0] = '\0';
	if (strncmp(action, "cmd:", 4) == 0 || strncmp(action, "run:", 4) == 0)
	{
		strcopy(out, maxlen, action[4]);
	}
}

/** This server, under the map: what else there is. */
#define HELP_SERVER_HOP "Another mode? Type !servers in chat."
#define HELP_SERVER_SITE "Your items and stats are on titan.tf too."

/** Play with friends, where this server has a Discord invite. */
#define HELP_FRIENDS_DISCORD_1 "Our Discord has news, event alerts and a"
#define HELP_FRIENDS_DISCORD_2 "chat with other players and staff."

/** Private messages (titan-chat/dm.sp), on servers that have them. */
#define HELP_FRIENDS_DM_1 "Write in private: !dm <name> <message>."
#define HELP_FRIENDS_DM_2 "Answer with !r. Your party: !pc <text>."

/** All commands: above the lines of a part, and the page of the full list. */
#define HELP_COMMANDS_SERVER "Linked to your Titan account."
#define HELP_COMMANDS_PLUS "Extras for Titan+ members."
#define HELP_COMMANDS_PLUS_MINE "You have Titan+. Thank you!"
#define HELP_COMMANDS_ALL_1 "Every command, with what it does, is on"
#define HELP_COMMANDS_ALL_2 "our website:"

/** Text above the numbered lines of Upgrades and loadout. `autoBuy`: upgrades are bought for this player. */
void Help_UpgradesText(bool mvm, bool autoBuy, char[] first, char[] second, int maxlen)
{
	if (mvm && !autoBuy)
	{
		strcopy(first, maxlen, "Buy upgrades at the upgrade station with");
		strcopy(second, maxlen, "the cash robots drop.");
		return;
	}
	strcopy(first, maxlen, mvm ? "Upgrades are bought for you with the cash" : "Items you win or buy on Titan. They are");
	strcopy(second, maxlen, mvm ? "robots drop. You choose what comes first." : "separate from your TF2 backpack.");
}

#define HELP_EARN_LEVEL_2 "raises your level."
#define HELP_EARN_CREDITS_1 "Credits are our game money. A $ price in our"
#define HELP_EARN_CREDITS_2 "shop means credits. You get gems by playing."

/** The live part of Earn and spend. `credits` as "$1,250.50": here a $ is explained, so it goes. */
void Help_EarnText(int level, const char[] credits, const char[] gems, char[] first, char[] wallet, int maxlen)
{
	Format(first, maxlen, "You are level %d. Playing gives XP, and XP", level);
	Format(wallet, maxlen, "You have %s credits and %s gems.", credits[credits[0] == '$' ? 1 : 0], gems);
}
