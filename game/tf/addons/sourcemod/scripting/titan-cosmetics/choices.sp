// titan-cosmetics: choices that were saved on one game server only and now follow the
// player's account (titantf/titan#1494, #416; the settings list of #668). Three old plugins
// keep running for what they do, and this file keeps their saved on/off choices the same as
// the account's:
//
//   account setting   old plugin          its own saved value (clientprefs cookie)
//   buildingHats      buildinghats        BuildingHats "0" / "1", empty is on
//   saySounds         saysounds           saysoundsplay "0" / "1", empty is on
//   saySoundsChat     saysounds           saysoundschatmsg "0" / "1", empty is on
//   sprayRulesSeen    preventnsfwsprays   preventnsfw "true" once the spray rules were accepted
//
// The account wins when a player joins; a change made with the old plugin's command (such as
// !buildinghats) goes to the account within CHOICES_POLL seconds. The footprints and killstreak
// plugins are replaced by footprints.sp and killstreak.sp, which own their commands. The pet
// of pets_tf2 is kept the same way by pets.sp (#419).
//
// Carry-over, once per player and server (cookie titan_choices, see CARRIED_*): what a player had already
// chosen here goes to the account with the time they chose it, so the newest choice of all
// servers wins. Defaults are not sent. The old values are only read, never cleared.
//
// Log lines (grep "choices:"):
//   choices: <player> loaded from the account: skins=... footprints=... killstreak=... ...
//   choices: <player> had N choices saved on this server, sent to the account: ...
//
// Trails: the trail of the account is !ctrail (titan-plus), so the commands of the old
// trails plugin, which was for admins and saved nothing, open that one. !hide still works.

#define FOOTPRINTS_KEY "footprints"
#define KILLSTREAK_KEY "killstreakAmount"
#define CHOICES_POLL 5.0
// Values of the cookie titan_choices: what was carried over from this server so far.
#define CARRIED_FIRST 1
#define CARRIED_PETS 2

enum OldChoice
{
	Old_BuildingHats = 0,
	Old_SaySounds,
	Old_SaySoundsChat,
	Old_SprayRules,
	Old_Footprints,
	Old_FootprintsRandom,
	Old_Killstreak,
	Old_KillstreakAmount,
	Old_PetType,
	Old_PetSkin,
	Old_PetDye,
	Old_PetName,
	OLD_CHOICES
}

static const char s_sOldCookies[OLD_CHOICES][] = {
	"BuildingHats", "saysoundsplay", "saysoundschatmsg", "preventnsfw",
	"footprints", "footprintsRandom", "killstreak_kstoggle", "killstreak_ksamount",
	"sm_pets_type", "sm_pets_skin", "sm_pets_color", "sm_pets_name"
};

// The first four rows of OldChoice: kept the same as the account.
#define CHOICES_SYNCED 4
static const char s_sSyncKeys[CHOICES_SYNCED][] = { "buildingHats", "saySounds", "saySoundsChat", "sprayRulesSeen" };
static const char s_sTrailCommands[][] = { "sm_chroma", "sm_chromat", "sm_chromatrail", "sm_chromatrails", "sm_trail2", "sm_trails2" };

// These plugins keep the value in memory and read the cookie again in OnClientCookiesCached.
static const char s_sSyncPlugins[CHOICES_SYNCED][] = { "buildinghats.smx", "", "", "preventnsfwsprays.smx" };

static Cookie s_hOld[OLD_CHOICES];
static Cookie s_hCarried;
static bool s_bCookies;
/** The old plugin's value at the last look, -1 before the first one. */
static int s_iKnown[MAXPLAYERS + 1][CHOICES_SYNCED];
/** Carry-over events without an answer yet. */
static int s_iCarrying[MAXPLAYERS + 1];
static int s_iLoggedUser[MAXPLAYERS + 1];

void Choices_Init()
{
	s_bCookies = GetFeatureStatus(FeatureType_Native, "Cookie.Cookie") == FeatureStatus_Available;
	if (s_bCookies)
	{
		s_hCarried = new Cookie("titan_choices", "The choices saved on this server were sent to the titan.tf account", CookieAccess_Private);
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		Choices_Reset(client);
	}
	for (int i = 0; i < sizeof(s_sTrailCommands); i++)
	{
		AddCommandListener(Listener_OldTrail, s_sTrailCommands[i]);
	}
	CreateTimer(CHOICES_POLL, Choices_Poll, _, TIMER_REPEAT);
	LogMessage("choices: titan-cosmetics %s keeps footprints, killstreaks, building hats, say sounds, spray rules and pets on the account%s",
		TITAN_VERSION, s_bCookies ? "" : " (no clientprefs: nothing to carry over)");
}

void Choices_Reset(int client)
{
	for (int row = 0; row < CHOICES_SYNCED; row++)
	{
		s_iKnown[client][row] = -1;
	}
	s_iCarrying[client] = 0;
	Pets_Reset(client);
}

/** The account's value of a setting. False while it is not known, or the API is older than the setting. */
bool Choices_Get(int client, const char[] key, int &value)
{
	return g_bApi && TitanAPI_GetSetting(client, key, value);
}

/** An old plugin's saved value. False without that plugin on this server, or before the values are loaded. */
bool Choices_GetOld(int client, OldChoice choice, char[] value, int maxlen)
{
	value[0] = '\0';
	if (!s_bCookies || !AreClientCookiesCached(client))
	{
		return false;
	}
	if (s_hOld[choice] == null)
	{
		s_hOld[choice] = Cookie.Find(s_sOldCookies[choice]);
		if (s_hOld[choice] == null)
		{
			return false;
		}
	}
	s_hOld[choice].Get(client, value, maxlen);
	return true;
}

/** Saves an old plugin's value. Only after Choices_GetOld answered for it. */
void Choices_SetOld(int client, OldChoice choice, const char[] value)
{
	if (s_hOld[choice] != null)
	{
		s_hOld[choice].Set(client, value);
	}
}

/** An old on/off value as 0 or 1, -1 when there is none to read. */
static int Choices_OldFlag(int client, int row)
{
	char value[16];
	if (!Choices_GetOld(client, view_as<OldChoice>(row), value, sizeof(value)))
	{
		return -1;
	}
	if (row == view_as<int>(Old_SprayRules))
	{
		return StrEqual(value, "true") ? 1 : 0;
	}
	return StrEqual(value, "0") ? 0 : 1;
}

/** Makes the old plugin use the account's choice. */
static void Choices_SetOldFlag(int client, int row, bool on)
{
	bool rules = row == view_as<int>(Old_SprayRules);
	s_hOld[row].Set(client, rules ? "true" : (on ? "1" : "0"));
	if (s_sSyncPlugins[row][0] != '\0')
	{
		Choices_ReloadOld(client, s_sSyncPlugins[row]);
	}
}

/** Makes a plugin that keeps its choices in memory read the saved ones again. */
void Choices_ReloadOld(int client, const char[] file)
{
	Handle plugin = FindPluginByFile(file);
	if (plugin == null || GetPluginStatus(plugin) != Plugin_Running)
	{
		return;
	}
	Function reload = GetFunctionByName(plugin, "OnClientCookiesCached");
	if (reload != INVALID_FUNCTION)
	{
		Call_StartFunction(plugin, reload);
		Call_PushCell(client);
		Call_Finish();
	}
}

/** The player's account settings are here, live and with these settings in them. */
static bool Choices_IsLoaded(int client)
{
	int value;
	return g_bApi && Cosmetics_IsHuman(client) && TitanAPI_IsPlayerLoaded(client) && !TitanAPI_IsPlayerFromCache(client)
		&& TitanAPI_GetSetting(client, "sprayRulesSeen", value);
}

/** Everything of this file for one player: on load, on a settings change and every CHOICES_POLL seconds. */
void Choices_Update(int client)
{
	if (!Choices_IsLoaded(client))
	{
		return;
	}
	if (s_bCookies && AreClientCookiesCached(client))
	{
		Choices_Carry(client);
		if (s_iCarrying[client] == 0)
		{
			for (int row = 0; row < CHOICES_SYNCED; row++)
			{
				Choices_Sync(client, row);
			}
			Pets_Sync(client);
		}
	}
	Choices_LogLoaded(client);
}

static void Choices_Sync(int client, int row)
{
	int account;
	int old = Choices_OldFlag(client, row);
	if (old == -1 || !TitanAPI_GetSetting(client, s_sSyncKeys[row], account))
	{
		return;
	}
	account = account != 0 ? 1 : 0;
	// Accepting the spray rules is never taken back.
	bool onlyOn = row == view_as<int>(Old_SprayRules);
	bool changedHere = s_iKnown[client][row] != -1 && old != s_iKnown[client][row];
	s_iKnown[client][row] = old;
	if (old == account)
	{
		return;
	}
	if (onlyOn ? old == 1 : changedHere)
	{
		TitanAPI_SetSetting(client, s_sSyncKeys[row], old);
		LogMessage("choices: %N changed %s to %d in game, saved on the account", client, s_sSyncKeys[row], old);
		return;
	}
	s_iKnown[client][row] = account;
	Choices_SetOldFlag(client, row, account == 1);
}

public Action Choices_Poll(Handle timer)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Cosmetics_IsHuman(client))
		{
			Choices_Update(client);
			Footprints_Update(client);
			Killstreak_Update(client);
		}
	}
	return Plugin_Continue;
}

/* -------------------------------- carry-over ------------------------------- */

/** When an old plugin's value was saved, 0 when it never was. */
int Choices_OldTime(int client, OldChoice choice)
{
	return s_hOld[choice] != null ? s_hOld[choice].GetClientTime(client) : 0;
}

/** Sends one old choice with the time it was made, and uses it here at once. */
void Choices_Send(int client, const char[] key, int value, int at, char[] sent, int maxlen)
{
	JSONObject patch = new JSONObject();
	patch.SetInt(key, value);
	char text[64];
	FormatEx(text, sizeof(text), "%s=%d", key, value);
	Choices_SendPatch(client, patch, at, text, sent, maxlen);
}

/** The same for a patch of any settings, which it deletes; `text` is for the log line. */
void Choices_SendPatch(int client, JSONObject patch, int at, const char[] text, char[] sent, int maxlen)
{
	JSONObject payload = new JSONObject();
	payload.Set("patch", patch);
	if (at > 0)
	{
		payload.SetInt("at", at);
	}
	if (TitanAPI_EmitWithCallback(client, TITAN_EV_PLAYER_SETTINGS_SET, payload, TITAN_EV_PLAYER_SETTINGS_SET_FLAGS, Choices_OnSent, GetClientUserId(client)))
	{
		s_iCarrying[client]++;
		TitanAPI_PatchLocal(client, "settings", patch);
		Format(sent, maxlen, "%s %s", sent, text);
	}
	delete patch;
	delete payload;
}

/** The last answer: read the account again, as a newer choice from elsewhere may have won. */
public void Choices_OnSent(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any userid)
{
	int client = GetClientOfUserId(userid);
	if (client == 0 || s_iCarrying[client] == 0 || status == TitanEvent_Retry)
	{
		return;
	}
	s_iCarrying[client]--;
	if (s_iCarrying[client] == 0 && g_bApi)
	{
		TitanAPI_RefreshPlayer(client, "settings");
	}
}

static void Choices_Carry(int client)
{
	char value[16], sent[256];
	s_hCarried.Get(client, value, sizeof(value));
	int carried = StringToInt(value);
	bool pets = Pets_Known(client);
	if (carried >= (pets ? CARRIED_PETS : CARRIED_FIRST))
	{
		return;
	}
	IntToString(pets ? CARRIED_PETS : CARRIED_FIRST, value, sizeof(value));
	s_hCarried.Set(client, value);
	if (carried < CARRIED_FIRST)
	{
		Choices_CarryFirst(client, sent, sizeof(sent));
	}
	if (pets)
	{
		Pets_Carry(client, sent, sizeof(sent));
	}
	if (s_iCarrying[client] > 0)
	{
		LogMessage("choices: %L had %d choices saved on this server, sent to the account:%s", client, s_iCarrying[client], sent);
	}
}

/** The choices of #1494 and #416. */
static void Choices_CarryFirst(int client, char[] sent, int maxlen)
{
	for (int row = 0; row < CHOICES_SYNCED; row++)
	{
		int flag = Choices_OldFlag(client, row);
		if (flag != -1 && flag == (row == view_as<int>(Old_SprayRules) ? 1 : 0))
		{
			Choices_Send(client, s_sSyncKeys[row], flag, Choices_OldTime(client, view_as<OldChoice>(row)), sent, maxlen);
		}
	}
	int footprints = Footprints_Old(client);
	if (footprints > 0)
	{
		Choices_Send(client, FOOTPRINTS_KEY, footprints, Choices_OldTime(client, Old_Footprints), sent, maxlen);
	}
	int amount = Killstreak_Old(client);
	if (amount > 0)
	{
		int toggled = Choices_OldTime(client, Old_Killstreak);
		int set = Choices_OldTime(client, Old_KillstreakAmount);
		Choices_Send(client, KILLSTREAK_KEY, amount, toggled > set ? toggled : set, sent, maxlen);
	}
}

/* ----------------------------------- log ----------------------------------- */

/** One line per visit for a player who chose anything, so a log shows a choice of another server arrive. */
static void Choices_LogLoaded(int client)
{
	int user = GetClientUserId(client);
	if (s_iLoggedUser[client] == user)
	{
		return;
	}
	s_iLoggedUser[client] = user;
	char skins[256];
	for (int cls = 1; cls <= 9; cls++)
	{
		if (g_sSkins[client][cls][0] != '\0')
		{
			int slash = FindCharInString(g_sSkins[client][cls], '/', true);
			Format(skins, sizeof(skins), "%s%s%s:%s", skins, skins[0] != '\0' ? "," : "", g_sClassKeys[cls], g_sSkins[client][cls][slash + 1]);
		}
	}
	int footprints, amount, sheen, effect, hats = 1, sounds = 1, messages = 1, rules;
	TitanAPI_GetSetting(client, FOOTPRINTS_KEY, footprints);
	TitanAPI_GetSetting(client, KILLSTREAK_KEY, amount);
	TitanAPI_GetSetting(client, "killstreakSheen", sheen);
	TitanAPI_GetSetting(client, "killstreakEffect", effect);
	TitanAPI_GetSetting(client, "buildingHats", hats);
	TitanAPI_GetSetting(client, "saySounds", sounds);
	TitanAPI_GetSetting(client, "saySoundsChat", messages);
	TitanAPI_GetSetting(client, "sprayRulesSeen", rules);
	char pet[48];
	bool hasPet = Pets_Describe(client, pet, sizeof(pet));
	if (skins[0] == '\0' && !hasPet && !footprints && !amount && !sheen && !effect && hats && sounds && messages && !rules)
	{
		return;
	}
	if (skins[0] == '\0')
	{
		strcopy(skins, sizeof(skins), "none");
	}
	LogMessage("choices: %L loaded from the account: skins=%s footprints=%d killstreak=%d sheen=%d effect=%d buildinghats=%d saysounds=%d/%d sprayrules=%d %s",
		client, skins, footprints, amount, sheen, effect, hats, sounds, messages, rules, pet);
}

/* ----------------------------------- menu ---------------------------------- */

/** The options of a choice setting as a menu, the current one ticked. The item info is the value. */
void Choices_Menu(int client, const char[] key, MenuHandler handler, int position = 0)
{
	int def = TitanSettings_Find(key);
	int current;
	if (def == -1 || !Choices_Get(client, key, current))
	{
		return;
	}
	Menu menu = new Menu(handler, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	Titan_MenuTitle(menu, "%s\n \n", g_TitanSettings[def].label);
	char info[8], text[64];
	int first = g_TitanSettings[def].firstOption;
	for (int row = first; row < first + g_TitanSettings[def].optionCount; row++)
	{
		int value = g_TitanSettingOptions[row].value;
		IntToString(value, info, sizeof(info));
		Format(text, sizeof(text), "%s%s", value == current ? "» " : "", g_TitanSettingOptions[row].label);
		menu.AddItem(info, text);
	}
	menu.ExitBackButton = true;
	menu.DisplayAt(client, position, MENU_TIME_FOREVER);
}

/** The value picked in a Choices_Menu. */
int Choices_Picked(Menu menu, int item)
{
	char info[8];
	menu.GetItem(item, info, sizeof(info));
	return StringToInt(info);
}

/**
 * For the listener of a command that an old plugin registers too: true when this file's
 * command answers and the old one must not. Without the setting (the website is older than
 * this plugin, or the player is not loaded yet) the old plugin still answers.
 */
bool Choices_TakesOver(int client, const char[] key)
{
	int value;
	return Cosmetics_IsHuman(client) && Choices_Get(client, key, value);
}

/** One trail per player, the account's. */
public Action Listener_OldTrail(int client, const char[] command, int args)
{
	if (!Cosmetics_IsHuman(client) || !CommandExists("sm_ctrail"))
	{
		return Plugin_Continue;
	}
	FakeClientCommand(client, "sm_ctrail");
	return Plugin_Stop;
}

/** The answer when nothing is loaded yet and no old plugin answers. */
void Choices_ReplyLoading(int client, const char[] oldPlugin)
{
	if (Cosmetics_IsHuman(client) && FindPluginByFile(oldPlugin) == null)
	{
		Cosmetics_Reply(client, "Your settings are still loading. Try again in a moment.");
	}
}
