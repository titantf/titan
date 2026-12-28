// titan-mvm: optional auto-upgrade (titantf/titan#817, #1327).
//
//   sm_autoupgrade    players: turns auto-upgrade on or off (the same switch as !settings > General)
//   sm_upgradeorder   players: what it buys first, per class (autoupgrade-order.sp)
//
// The choice is the account setting mvmAutoUpgrade (packages/contracts/src/player-settings.ts,
// !settings > General and the website), read through titan-api. It is on for everyone: only an
// explicit off, the player's own choice, keeps it off (#1327).
// What counts as an explicit off:
//   setting   a stored value with a write time. titan-api's server answers "on" for a value without
//             one, which only an older release's database default can have written.
//   cookie    "0" in the clientprefs cookie titan_mvm_autoupgrade. Only !autoupgrade ever writes it.
//   session   !autoupgrade typed since the player joined.
// They are read in that order: the setting while titan-api's settings have the key, else this
// session, else the cookie, else on. While the setting or the cookie of a player who just joined is
// still loading, nothing is bought for up to AUTO_LOAD_WAIT seconds, so an off is never missed.
// The first time a player is seen with the key in titan-api's settings, a cookie "0" turns the
// setting off (once) and the cookie is cleared, so a later "on" in !settings stays on.
//
// A player who has it on, alive on RED, buys without walking to a station (#1327): between waves, for
// AUTO_OPEN seconds after a wave starts and after each of their spawns, and in a station at any time.
// Their cash goes to their class's plan, in order: a step buys its upgrade one level at a time until TF2
// turns it down (capped, or not for the item in that slot), then the plan goes on with the next step. A
// step that costs more than the cash left does not stop the plan: later steps that fit are bought, and
// it is first in line again at the next cash. The plan runs again whenever the cash changes (pickups,
// wave bonus, a refund), at a spawn, a class or weapon change, a wave start, after a lost wave, when the
// map switches the station to another list, and AUTO_TICK seconds after a batch that hit its limit. A spawn, a change,
// a wave start and a refund also retry what TF2 turned down; other cash only what it may have been too low for
// (autoupgrade-tries.sp, #2287). While the no upgrades side quest runs, nothing is bought.
//
// The last steps of each plan are extras, the rest of what suits the class: on TF2's own list they wait
// until the steps before them are maxed. The canteen is filled when it is empty, with one kind of charge.
// After the plan come the extended upgrades of the class (autoupgrade-extended.sp, #1640), then every other upgrade
// the player's items take (autoupgrade-rest.sp), but not what autoupgrade-never.sp names: only an own pick buys that.
//
// The station's list is the one TF2 uses now: its stock list, or a custom list such as the Machine
// Attacks lists (scripts/ma_pu) that episodes 7 and 8 switch to. A plan step the list does not have
// is skipped, and on another class's list nothing is bought (autoupgrade-lists.sp). On Machine Attacks each
// player has their own list (upgrade-lists.sp, #1675): there it buys from PREMIUM and the class's own list,
// whatever sign anybody shoots. So the plans name the stock upgrades and, after them, the Machine Attacks class
// upgrades. Buys go through TF2's own upgrade command, as !upgrades does (upgrade-menu.sp), so TF2
// keeps the prices, the caps and the checkpoint of a lost wave. After a class change or a weapon swap the
// cash of the old upgrades comes back (autoupgrade-lost.sp); autoupgrade-refund.sp is the full refund.
// Manual buys stay as they are, only the player's own cash is spent, and bots never auto-buy.
//
// Plans: autoupgrade-plans.sp, built into the plugin. A player can change the order of a plan.
// Log lines (grep "autoupgrade:"); each buy or skip: autoupgrade-spend.sp.
//   autoupgrade: loaded titan-mvm <version>, mode=opt-out (default on, only an explicit off keeps it off), stored in setting mvmAutoUpgrade, else cookie titan_mvm_autoupgrade
//   autoupgrade: <steamid> turned it on|off with !autoupgrade (kept in setting|cookie|session)
//   autoupgrade: <player> had it off|on in game: turned off|on in !settings too
//
// What was bought shows in a centre hint (autoupgrade-hint.sp), with one upgrade sound per batch.
// When a mission starts (a player's first spawn on RED with it), chat says once whether it is on or
// off and which command changes that (#1550).

#undef REQUIRE_EXTENSIONS
#include <clientprefs>
#define REQUIRE_EXTENSIONS

#include "autoupgrade-say.sp"
#include "autoupgrade-quest.sp"
#include "autoupgrade-data.sp"
#include "autoupgrade-items.sp"
#include "autoupgrade-hint.sp"
#include "autoupgrade-order.sp"
#include "autoupgrade-spend.sp"
#include "autoupgrade-refund.sp"
#include "autoupgrade-order-menu.sp"

#define AUTO_SETTING "mvmAutoUpgrade"
#define AUTO_LOAD_WAIT 20.0
#define AUTO_OPEN 5.0

enum AutoChoice
{
	AutoChoice_Off = 0,
	AutoChoice_On,
	AutoChoice_Loading
}

static bool s_bAutoReady;
static Cookie s_hAutoCookie;
static int s_iAutoUser[MAXPLAYERS + 1];
static bool s_bAutoLocal[MAXPLAYERS + 1];
static bool s_bAutoChosen[MAXPLAYERS + 1];
static bool s_bAutoMoved[MAXPLAYERS + 1];
static bool s_bAutoPending[MAXPLAYERS + 1];
static int s_iAutoCash[MAXPLAYERS + 1];
static int s_iAutoClass[MAXPLAYERS + 1];
static int s_iAutoItems[MAXPLAYERS + 1];
static int s_iAutoGen;
static bool s_bAutoCarrying[MAXPLAYERS + 1];   // CashCarry_Tick of the last whole second
static bool s_bAutoMore[MAXPLAYERS + 1];       // the batch hit its limit
static bool s_bAutoHalf;                       // a tick between two seconds: only for those batches
static float s_fAutoSeen[MAXPLAYERS + 1];
static float s_fAutoOpen[MAXPLAYERS + 1];
static char s_sAutoMissionHint[MAXPLAYERS + 1][64];

/** From AskPluginLoad2. */
void AutoUpgrade_MarkOptional()
{
	MarkNativeAsOptional("TitanMissions_NoUpgradesRunning");
	MarkNativeAsOptional("TitanMissions_BuffBought"); // buffs-buy.sp
	AutoRefund_CreateNative();
}

/** From UpgradeFiles_OnMapStart: registers once, reloads the plans, forgets the last map's list. */
void AutoUpgrade_OnMapStart()
{
	if (!s_bAutoReady)
	{
		s_bAutoReady = true;
		if (GetFeatureStatus(FeatureType_Native, "Cookie.Cookie") == FeatureStatus_Available)
		{
			// The choice while titan-api lacks the setting.
			s_hAutoCookie = new Cookie("titan_mvm_autoupgrade", "MvM auto-upgrade while the setting mvmAutoUpgrade is not stored (1 on, 0 off)", CookieAccess_Private);
		}
		RegConsoleCmd("sm_autoupgrade", Command_AutoUpgrade, "Let your MvM cash buy your class's upgrades for you, or stop it: sm_autoupgrade [on|off]");
		RegConsoleCmd("sm_upgradeorder", Command_UpgradeOrder, "Choose what MvM auto-upgrade buys first for each class: weapons, body, canteen or single upgrades");
		HookEventEx("mvm_begin_wave", AutoUpgrade_OnWaveStart, EventHookMode_PostNoCopy);
		HookEventEx("mvm_wave_failed", AutoUpgrade_OnRetry, EventHookMode_PostNoCopy);
		HookEventEx("upgrades_file_changed", AutoUpgrade_OnRetry);
		HookEventEx("player_spawn", AutoUpgrade_OnSpawn);
		char commit[48];
		strcopy(commit, sizeof(commit), TITAN_COMMIT);
		LogMessage("autoupgrade: loaded titan-mvm %s%s%s, mode=opt-out (default on, only an explicit off keeps it off), stored in setting %s, else cookie titan_mvm_autoupgrade%s",
			TITAN_VERSION, commit[0] != '\0' ? " " : "", commit, AUTO_SETTING, s_hAutoCookie == null ? " (no clientprefs: this session)" : "");
		AutoLost_Init();
	}
	AutoUpgrade_DataOnMapStart();
	AutoCarry_OnMapStart();
	PrecacheScriptSound(AUTO_SOUND);
	for (int client = 1; client <= MaxClients; client++)
	{
		s_iAutoCash[client] = -1;
		s_bAutoMore[client] = false;
		AutoUpgrade_ForgetAll(client);
		AutoHint_Forget(client);
		AutoLost_Forget(client);
		s_fAutoSeen[client] = 0.0;
		s_fAutoOpen[client] = 0.0;
		AutoSay_ForgetHeld(client);
		s_sAutoMissionHint[client][0] = '\0';
	}
	CreateTimer(AUTO_TICK, AutoUpgrade_Tick, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

/** The mission-start hint: a player's first spawn on RED with this mission (#1302). */
void AutoUpgrade_OnSpawn(Event event, const char[] name, bool dontBroadcast)
{
	int user = event.GetInt("userid");
	int client = GetClientOfUserId(user);
	if (client < 1 || Upgrade_IsBot(client) || !Mvm_Playing())
	{
		return;
	}
	AutoUpgrade_Own(client);
	// A respawn (or a class or loadout change, which respawns) tries the whole plan again at once.
	s_iAutoCash[client] = -1;
	s_fAutoOpen[client] = GetGameTime() + AUTO_OPEN;
	AutoUpgrade_ForgetRefused(client);
	RequestFrame(AutoLost_SpawnFrame, user);
	char popfile[64];
	Mvm_Popfile(popfile, sizeof(popfile));
	if (popfile[0] == '\0' || StrEqual(popfile, s_sAutoMissionHint[client], false))
	{
		return;
	}
	strcopy(s_sAutoMissionHint[client], sizeof(s_sAutoMissionHint[]), popfile);
	CreateTimer(3.0, AutoUpgrade_MissionHint, user, TIMER_FLAG_NO_MAPCHANGE);
}

Action AutoUpgrade_MissionHint(Handle timer, int user)
{
	int client = GetClientOfUserId(user);
	if (client < 1 || !IsClientInGame(client) || TF2_GetClientTeam(client) != TFTeam_Red)
	{
		return Plugin_Stop;
	}
	AutoChoice choice = AutoUpgrade_Choice(client);
	if (choice == AutoChoice_Loading)
	{
		// A stored off may still be on its way: AUTO_LOAD_WAIT seconds at most.
		CreateTimer(3.0, AutoUpgrade_MissionHint, user, TIMER_FLAG_NO_MAPCHANGE);
		return Plugin_Stop;
	}
	AutoSay_MissionStart(client, choice == AutoChoice_On);
	return Plugin_Stop;
}

/** The cash still in hand is spent as the wave starts, wherever the player stands. */
void AutoUpgrade_OnWaveStart(Event event, const char[] name, bool dontBroadcast)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		s_fAutoOpen[client] = GetGameTime() + AUTO_OPEN;
	}
	AutoUpgrade_Retry();
}

/** Lost wave, or the map switched the station's list (Machine Attacks). */
void AutoUpgrade_OnRetry(Event event, const char[] name, bool dontBroadcast)
{
	AutoUpgrade_Retry();
	// The caps that were reached may be open again: a lost wave takes back what was bought in it.
	for (int client = 1; client <= MaxClients; client++)
	{
		AutoUpgrade_ForgetAll(client);
	}
}

/** From upgrade-lists.sp: this player has another list, so their cash may buy something now. */
void AutoUpgrade_ListPicked(int client)
{
	s_iAutoCash[client] = -1;
}

/** Every player is tried again, upgrades TF2 turned down included. */
static void AutoUpgrade_Retry()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		s_iAutoCash[client] = -1;
		AutoUpgrade_ForgetRefused(client);
	}
}

public Action Command_AutoUpgrade(int client, int args)
{
	if (client == 0)
	{
		ReplyToCommand(client, "[titan-mvm] Players turn auto-upgrade on or off in game.");
		return Plugin_Handled;
	}
	AutoUpgrade_Own(client);
	bool on = AutoUpgrade_Choice(client) == AutoChoice_Off;
	if (args > 0 && !Mods_OnOffArg(1, on))
	{
		Titan_PrintToChat(client, "Type !autoupgrade on or !autoupgrade off.");
		return Plugin_Handled;
	}
	AutoUpgrade_Set(client, on);
	return Plugin_Handled;
}

/** The player turned it off (autoupgrade-order-menu.sp). */
bool AutoUpgrade_IsOff(int client)
{
	AutoUpgrade_Own(client);
	return AutoUpgrade_Choice(client) == AutoChoice_Off;
}

/**
 * Saves the choice where it lasts (the setting, else the cookie, else this session) and always
 * answers with the new state: short lines, so chat never drops or cuts them (#1327, #1550).
 */
static void AutoUpgrade_Set(int client, bool on)
{
	int value;
	char kept[8] = "session";
	if (AutoUpgrade_ApiValue(client, value))
	{
		TitanAPI_SetSetting(client, AUTO_SETTING, on ? 1 : 0);
		strcopy(kept, sizeof(kept), "setting");
	}
	else if (s_hAutoCookie != null && AreClientCookiesCached(client))
	{
		// Not sent to titan-api: an API without the key would drop it with the rest of the patch.
		s_hAutoCookie.Set(client, on ? "1" : "0");
		strcopy(kept, sizeof(kept), "cookie");
	}
	s_bAutoLocal[client] = on;
	s_bAutoChosen[client] = true;
	// Typed before titan-api had the setting: it goes there as soon as it does.
	s_bAutoPending[client] = !StrEqual(kept, "setting");
	if (s_bAutoPending[client])
	{
		s_bAutoMoved[client] = false;
	}
	s_iAutoCash[client] = -1;
	AutoUpgrade_Forget(client);
	char steamid[32];
	AutoUpgrade_SteamId(client, steamid, sizeof(steamid));
	LogMessage("autoupgrade: %s turned it %s with !autoupgrade (kept in %s)", steamid, on ? "on" : "off", kept);
	AutoSay_Switched(client, on);
}

/** Resets a client's state when the slot changed hands. */
static void AutoUpgrade_Own(int client)
{
	int user = GetClientUserId(client);
	if (s_iAutoUser[client] == user)
	{
		return;
	}
	s_iAutoUser[client] = user;
	s_bAutoLocal[client] = false;
	s_bAutoChosen[client] = false;
	s_bAutoMoved[client] = false;
	s_bAutoPending[client] = false;
	s_fAutoSeen[client] = 0.0;
	s_iAutoCash[client] = -1;
	s_iAutoClass[client] = 0;
	s_sAutoMissionHint[client][0] = '\0';
	AutoUpgrade_ForgetAll(client);
	AutoHint_Forget(client);
	AutoOrder_Forget(client);
	AutoSay_ForgetHeld(client);
}

/** The setting when titan-api has the player and its settings have the key; false otherwise. */
static bool AutoUpgrade_ApiValue(int client, int &value)
{
	if (!g_bApi || !TitanAPI_IsPlayerLoaded(client))
	{
		return false;
	}
	AutoUpgrade_Move(client);
	AutoOrder_Move(client);
	return TitanAPI_GetSetting(client, AUTO_SETTING, value);
}

/**
 * The player's choice: the setting when titan-api has it, else the switch from this session, else
 * the cookie. On when they never chose; Loading while a stored off may still be on its way.
 */
static AutoChoice AutoUpgrade_Choice(int client)
{
	int value;
	if (AutoUpgrade_ApiValue(client, value))
	{
		return value != 0 ? AutoChoice_On : AutoChoice_Off;
	}
	if (s_bAutoChosen[client])
	{
		return s_bAutoLocal[client] ? AutoChoice_On : AutoChoice_Off;
	}
	bool cookies = s_hAutoCookie != null && AreClientCookiesCached(client);
	if (cookies)
	{
		char saved[4];
		s_hAutoCookie.Get(client, saved, sizeof(saved));
		if (saved[0] == '0')
		{
			return AutoChoice_Off;
		}
	}
	if ((g_bApi && !TitanAPI_IsPlayerLoaded(client)) || (s_hAutoCookie != null && !cookies))
	{
		if (s_fAutoSeen[client] == 0.0)
		{
			s_fAutoSeen[client] = GetEngineTime();
		}
		if (GetEngineTime() - s_fAutoSeen[client] < AUTO_LOAD_WAIT)
		{
			return AutoChoice_Loading;
		}
	}
	return AutoChoice_On;
}

/**
 * Once per player, when titan-api's settings have the key: a choice typed this session before that,
 * or an off kept in the cookie, becomes the setting, and the cookie is cleared. A cookie "1" is only
 * cleared: on is the default, and a stored off is the player's newer choice.
 */
static void AutoUpgrade_Move(int client)
{
	int value;
	if (s_bAutoMoved[client] || (s_hAutoCookie != null && !AreClientCookiesCached(client))
		|| !TitanAPI_GetSetting(client, AUTO_SETTING, value))
	{
		return;
	}
	s_bAutoMoved[client] = true;
	bool off = value == 0;
	if (s_hAutoCookie != null)
	{
		char old[4];
		s_hAutoCookie.Get(client, old, sizeof(old));
		if (old[0] == '0')
		{
			off = true;
		}
		if (old[0] != '\0')
		{
			s_hAutoCookie.Set(client, "");
		}
	}
	if (s_bAutoPending[client])
	{
		off = !s_bAutoLocal[client];
		s_bAutoPending[client] = false;
	}
	if (off != (value == 0))
	{
		TitanAPI_SetSetting(client, AUTO_SETTING, off ? 0 : 1);
		LogMessage("autoupgrade: %L had it %s in game: turned %s in !settings too", client, off ? "off" : "on", off ? "off" : "on");
	}
}

Action AutoUpgrade_Tick(Handle timer)
{
	s_bAutoHalf = !s_bAutoHalf;
	for (int client = 1; !s_bAutoHalf && client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && !Upgrade_IsBot(client))
		{
			AutoUpgrade_Own(client);
			AutoHint_Tick(client);
			s_bAutoCarrying[client] = CashCarry_Tick(client); // before anything is bought (#1539)
		}
	}
	bool checked = false, between = false;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsClientInGame(client) || Upgrade_IsBot(client) || (s_bAutoHalf && !s_bAutoMore[client]))
		{
			continue;
		}
		AutoUpgrade_Own(client);
		s_bAutoMore[client] = false;
		if (AutoUpgrade_Choice(client) != AutoChoice_On)
		{
			// Turned on again later (!settings, the website): try at once, not at the next cash change.
			s_iAutoCash[client] = -1;
			continue;
		}
		if (s_bAutoCarrying[client] || !IsPlayerAlive(client) || TF2_GetClientTeam(client) != TFTeam_Red || AutoUpgrade_BowComes(client))
		{
			continue;
		}
		if (!checked)
		{
			if (!Mvm_Playing())
			{
				return Plugin_Continue;
			}
			checked = true;
			between = Mission_BetweenWaves();
			// A list the map switched without the event counts too.
			AutoUpgrade_Refresh();
			if (g_iAutoListGen != s_iAutoGen)
			{
				s_iAutoGen = g_iAutoListGen;
				AutoUpgrade_Retry();
			}
		}
		int class = view_as<int>(TF2_GetPlayerClass(client));
		if (AutoLost_Swapped(client) || AutoUpgrade_Released(client, class))
		{
			// The old weapon's cash is back, or their own or a shared list: it is spent now, also in a wave.
			s_iAutoCash[client] = -1;
			s_fAutoOpen[client] = GetGameTime() + AUTO_OPEN;
		}
		if (!between && GetGameTime() >= s_fAutoOpen[client] && !GetEntProp(client, Prop_Send, "m_bInUpgradeZone"))
		{
			continue;
		}
		int items = AutoUpgrade_Items(client);
		if (class != s_iAutoClass[client] || items != s_iAutoItems[client])
		{
			s_iAutoClass[client] = class;
			s_iAutoItems[client] = items;
			s_iAutoCash[client] = -1;
			AutoUpgrade_Forget(client);
		}
		// Changed in !upgradeorder or on the website: the new order is tried at once.
		if (AutoOrder_Changed(client, class))
		{
			s_iAutoCash[client] = -1;
			AutoUpgrade_Forget(client);
		}
		int cash = AutoUpgrade_Cash(client);
		if (cash == s_iAutoCash[client])
		{
			continue;
		}
		if (AutoUpgrade_QuestBlocks())
		{
			AutoUpgrade_Decide(client, class, -1, false, AUTO_SLOT_NONE, "-", 0, cash, "no-upgrades-quest");
			continue;
		}
		if (s_iAutoCash[client] != -1 && cash > s_iAutoCash[client])
		{
			AutoUpgrade_ForgetShort(client);
		}
		bool more = AutoUpgrade_Spend(client, class);
		s_bAutoMore[client] = more;
		// A batch that hit its limit goes on at the next tick, not only at the next cash change.
		s_iAutoCash[client] = more ? -1 : AutoUpgrade_Cash(client);
		if (more)
		{
			// Also when the wave has started: a lot of cash takes more than AUTO_OPEN seconds to spend.
			s_fAutoOpen[client] = GetGameTime() + AUTO_OPEN;
		}
	}
	return Plugin_Continue;
}
