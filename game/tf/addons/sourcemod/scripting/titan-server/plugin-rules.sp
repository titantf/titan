// titan-server: which plugins the switch of plugins.sp and template.sp leaves on
// (titantf/titan#329), whatever the website says. Two lists, the same as in
// packages/game-contract/src/domains/server-plugins.ts; a test keeps them equal
// (scripts/game/plugin-rules.test.ts):
//
// - core: other plugins need them, or they are there for bans, moderation, sign-in
//   or saving what players have. Never off.
// - needed: one of these stays on while a plugin that needs it is on; without it
//   SourceMod stops that plugin too ("Required plugin ... not found").
//
// Names count without folder and in any case. Tested in tests/test-titan-server.sp.
//
// Also here: the plugins every Mann vs. Machine server has. A release replaces the
// plugins a server has and never adds one, so a new one waits for setup.sh; until
// then the plugin report says that it is missing (titantf/titan#2633).

#define PLUGINS_FILE_LEN 128

static const char s_RulesCore[][] = {
	// The link to titan.tf, and who joins.
	"titan-api.smx", "titan-server.smx", "titan-players.smx",
	// What players have: credits, items, purchases, saved settings.
	"titan-economy.smx", "titan-items.smx", "titan-store.smx", "clientprefs.smx",
	// Staff and their rights.
	"titan-admin.smx", "admin-flatfile.smx", "admin-sql-prefetch.smx", "admin-sql-threaded.smx",
	"sql-admins.smx", "adminmenu.smx", "basecommands.smx",
	// Bans, gags, reports, cheats and what players may show.
	"titan-chat.smx", "titan-lock.smx", "antiflood.smx", "basebans.smx", "basecomm.smx",
	"preventnsfwsprays.smx", "sbpp_checker.smx", "sbpp_comms.smx", "sbpp_main.smx",
	"sbpp_report.smx", "sbpp_sleuth.smx", "stac.smx",
	// Libraries of the game modes a map config loads from disabled/.
	"nativevotes.smx", "tf2attributes.smx", "tf_econ_data.smx"
};

/** In pairs: the needed plugin, then one that does not run without it. */
static const char s_RulesNeeds[][] = {
	"mapchooser.smx", "nominations.smx",
	"mapchooser.smx", "rockthevote.smx",
	"ssh.smx", "supersprayhandler.smx",
	"titan-law.smx", "titan-challenges.smx",
	"titan-law.smx", "titan-contracts.smx",
	"titan-law.smx", "titan-missions.smx",
	"titan-law.smx", "titan-quests.smx",
	"umc-core.smx", "umc-adminmenu.smx",
	"umc-core.smx", "umc-echonextmap.smx",
	"umc-core.smx", "umc-endvote-warnings.smx",
	"umc-core.smx", "umc-endvote.smx",
	"umc-core.smx", "umc-mapcommands.smx",
	"umc-core.smx", "umc-nominate.smx",
	"umc-core.smx", "umc-rockthevote.smx",
	"umc-core.smx", "umc-timelimits.smx",
	"umc-core.smx", "umc-votecommand.smx",
	"voiceannounce_ex.smx", "voice_amount.smx"
};

/** What game/server/setup.sh installs with TITAN_GAMEMODES=mvm; game/server/plugin_load_test.py keeps them equal. The test reads it too. */
stock const char s_RulesMvm[][] = {
	"map-downloads.smx", "mvm_headshots.smx", "mvm_jumptowave.smx", "mvm_restart_wave.smx",
	"mvm_speedmode.smx", "titan-episodes.smx", "titan-ma-balance.smx", "titan-matalk.smx",
	"translationhook.smx"
};

/**
 * The plugins that belong on this server and are not there. `files`: every file of
 * plugins/ in lower case, with those that staff switched off. A server with half of
 * the MvM plugins is an MvM server.
 */
void Rules_Missing(ArrayList files, ArrayList missing)
{
	missing.Clear();
	for (int i = 0; i < sizeof(s_RulesMvm); i++)
	{
		if (files.FindString(s_RulesMvm[i]) == -1)
		{
			missing.PushString(s_RulesMvm[i]);
		}
	}
	if (missing.Length * 2 > sizeof(s_RulesMvm))
	{
		missing.Clear();
	}
}

/** One of the plugins that are never off. */
bool Rules_IsCore(const char[] file)
{
	int name = Rules_NameAt(file);
	for (int i = 0; i < sizeof(s_RulesCore); i++)
	{
		if (StrEqual(file[name], s_RulesCore[i], false))
		{
			return true;
		}
	}
	return false;
}

/** Other plugins may need this one: load it before them, unload it after them. */
bool Rules_IsNeeded(const char[] file)
{
	return Rules_Needs("", file);
}

/** A plugin in `have` needs `file` and is not in `off`: `user` is that plugin. */
bool Rules_NeededBy(const char[] file, ArrayList have, ArrayList off, char[] user, int maxlen)
{
	for (int i = 0; i < have.Length; i++)
	{
		have.GetString(i, user, maxlen);
		if (user[0] != '\0' && Rules_Needs(user, file) && !Rules_Lists(off, user))
		{
			return true;
		}
	}
	user[0] = '\0';
	return false;
}

/** Takes the files out of `off` that a plugin in `have` still needs; returns how many. */
int Rules_KeepNeeded(ArrayList off, ArrayList have)
{
	int kept = 0;
	char file[PLUGINS_FILE_LEN], user[PLUGINS_FILE_LEN];
	// From the start after each one: a plugin that stays on may need another itself.
	for (int i = 0; i < off.Length; i++)
	{
		off.GetString(i, file, sizeof(file));
		if (Rules_NeededBy(file, have, off, user, sizeof(user)))
		{
			LogMessage("Plugins: %s stays on, %s needs it", file, user);
			off.Erase(i);
			kept++;
			i = -1;
		}
	}
	return kept;
}

/** `user` does not run without `file`; an empty `user`: some plugin does not. */
static bool Rules_Needs(const char[] user, const char[] file)
{
	int name = Rules_NameAt(file), userName = Rules_NameAt(user);
	for (int i = 0; i + 1 < sizeof(s_RulesNeeds); i += 2)
	{
		if (StrEqual(file[name], s_RulesNeeds[i], false)
			&& (user[0] == '\0' || StrEqual(user[userName], s_RulesNeeds[i + 1], false)))
		{
			return true;
		}
	}
	return false;
}

static bool Rules_Lists(ArrayList files, const char[] file)
{
	char other[PLUGINS_FILE_LEN];
	for (int i = 0; i < files.Length; i++)
	{
		files.GetString(i, other, sizeof(other));
		if (StrEqual(other, file, false))
		{
			return true;
		}
	}
	return false;
}

/** Where the name of a file starts, after its folders. */
static int Rules_NameAt(const char[] file)
{
	return FindCharInString(file, '/', true) + 1;
}
