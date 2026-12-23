// titan-players: the pure half of !help: the credit of the stat-multiplier mods
// (TF2x10, TF2x1000) and the key commands. The texts of the screens and what
// each mode shows are in help_text.sp (#1562). The credit is shown once, under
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

#define HELP_KEY_LEN 32

/**
 * The commands of !help > All commands (#1192), in menu order. The "New
 * players" table of apps/fumadocs/content/docs/commands.mdx lists the same
 * names (scripts/game/help-keys.test.ts); the menu shows the description each
 * command registered, the text the docs' command list is generated from.
 */
static const char g_sHelpKeys[][] = { "sm_today", "sm_contract", "sm_shop", "sm_settings", "sm_rank", "sm_hop", "sm_commands" };

/** Number of key commands. */
int Help_KeyCount()
{
	return sizeof(g_sHelpKeys);
}

/** Console name of key command `index` (0 .. Help_KeyCount() - 1): "sm_today". */
void Help_KeyAt(int index, char[] name, int maxlen)
{
	strcopy(name, maxlen, g_sHelpKeys[index]);
}

/** Index of `name` among the key commands (any case, like the engine), or -1. */
int Help_KeyIndex(const char[] name)
{
	for (int i = 0; i < sizeof(g_sHelpKeys); i++)
	{
		if (StrEqual(g_sHelpKeys[i], name, false))
		{
			return i;
		}
	}
	return -1;
}

/** How a player types a command in chat: "sm_today" is "!today"; other names stay as they are. */
void Help_ChatName(const char[] command, char[] out, int maxlen)
{
	if (strncmp(command, "sm_", 3, false) == 0)
	{
		Format(out, maxlen, "!%s", command[3]);
	}
	else
	{
		strcopy(out, maxlen, command);
	}
}

/** Menu line of a command: "!today: Open the today menu" (a closing period dropped), or the bare name without a description. */
void Help_KeyLine(const char[] command, const char[] description, char[] out, int maxlen)
{
	char name[HELP_KEY_LEN];
	Help_ChatName(command, name, sizeof(name));
	if (description[0] == '\0')
	{
		strcopy(out, maxlen, name);
		return;
	}
	Format(out, maxlen, "%s: %s", name, description);
	int last = strlen(out) - 1;
	if (last >= 0 && out[last] == '.')
	{
		out[last] = '\0';
	}
}
