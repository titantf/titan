// titan-saysounds: say sounds (titantf/titan#1697). A player types the word of
// a sound as their whole chat message and everyone on the server hears it.
//
// Every sound is a "Say Sound" shop item (packages/contracts/src/say-sounds.ts).
// With titan_saysounds_must_own 1 a player must own the item to play the sound;
// a word they do not own is just chat and gets no answer, and `!sounds <word>` or
// a pick in `!sounds` opens its shop page (#1972). It is 0 until the sounds are
// on sale, and then everyone can play every sound.
//
// It replaces the third-party saysounds.smx. While that plugin still runs on a
// server, this one stays silent, so a word never plays twice (Say_OldPluginRuns).
//
// The account settings saySounds and saySoundsChat decide whether a player hears
// the sounds and sees who played them (titan-players/settings.sp).
//
// Modules (titan-saysounds/*.sp): sounds (the list), owned (which sounds a
// player owns), play (the word, the limits, the sound), menu (!sounds), staff
// (sm_sound_ban, sm_sound_unban, sm_sound_reset). One log line per played and
// per refused sound, with the player, the sound and the reason.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#undef REQUIRE_PLUGIN
#include <titan/chat>
#include <titan/store>
#include <basecomm>
#define REQUIRE_PLUGIN
#undef REQUIRE_EXTENSIONS
#include <clientprefs>
#define REQUIRE_EXTENSIONS
#include <sdktools>
#include <ripext>
#include <titan/api>
#include <titan/common/chat>
#include <titan/common/format>
#include <titan/search>
#include <titan/version>

/** The item type of @hype/contracts/say-sounds. */
#define SAY_ITEM_TYPE "Say Sound"
/** The third-party plugin this one replaces. */
#define SAY_OLD_PLUGIN "saysounds.smx"
/** Seconds after a map start until the status line: the shop list has loaded by then. */
#define SAY_STATUS_DELAY 30.0

ConVar g_cvMustOwn;
ConVar g_cvUnlimited;
ConVar g_cvLimit;
ConVar g_cvStaffLimit;
ConVar g_cvGap;
ConVar g_cvGapAll;
bool g_bApi;

#include "titan-saysounds/sounds.sp"
#include "titan-saysounds/owned.sp"
#include "titan-saysounds/play.sp"
#include "titan-saysounds/menu.sp"
#include "titan-saysounds/staff.sp"

public Plugin myinfo =
{
	name = "Titan Say Sounds",
	author = "Titan",
	description = "Type the word of a sound in chat and everyone hears it; the sounds are shop items",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	LoadTranslations("common.phrases");
	// No config file: the defaults here are the values of every server, and
	// server.cfg or sm_cvar changes them.
	g_cvMustOwn = CreateConVar("titan_saysounds_must_own", "0", "1 = a player must own a sound's shop item to play it; 0 = everyone can play every sound", _, true, 0.0, true, 1.0);
	g_cvUnlimited = CreateConVar("titan_saysounds_unlimited", "0", "1 = no limit on how many sounds a player plays (events); 0 = the limits below. The time between sounds stays", _, true, 0.0, true, 1.0);
	g_cvLimit = CreateConVar("titan_saysounds_limit", "5", "Sounds one player can play per round (0 = no limit)", _, true, 0.0);
	g_cvStaffLimit = CreateConVar("titan_saysounds_staff_limit", "15", "Sounds one staff member can play per round (0 = no limit)", _, true, 0.0);
	g_cvGap = CreateConVar("titan_saysounds_gap", "4.5", "Seconds a player waits between two sounds", _, true, 0.0, true, 600.0);
	g_cvGapAll = CreateConVar("titan_saysounds_gap_all", "1.5", "Seconds between two sounds of different players", _, true, 0.0, true, 600.0);
	g_cvMustOwn.AddChangeHook(Say_OnMustOwnChanged);
	g_cvUnlimited.AddChangeHook(Say_OnUnlimitedChanged);

	Sounds_Init();
	Play_Init();
	Menu_Init();
	Staff_Init();
	HookEvent("teamplay_round_start", Event_SayRoundStart, EventHookMode_PostNoCopy);
}

public void OnAllPluginsLoaded()
{
	g_bApi = LibraryExists(TITAN_API_LIBRARY);
	// A late load: the players who are already here.
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Say_IsHuman(client))
		{
			Staff_ReadBan(client);
			Owned_Check(client);
		}
	}
}

public void OnLibraryAdded(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = true;
	}
}

public void OnLibraryRemoved(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = false;
	}
}

public void OnMapStart()
{
	Sounds_Precache();
	Play_ResetCounts();
	CreateTimer(SAY_STATUS_DELAY, Timer_SayStatus, _, TIMER_FLAG_NO_MAPCHANGE);
}

public void Event_SayRoundStart(Event event, const char[] name, bool dontBroadcast)
{
	Play_ResetCounts();
}

public void OnClientConnected(int client)
{
	Owned_Reset(client);
	Play_ResetClient(client);
	Staff_ResetClient(client);
	Menu_ResetClient(client);
}

public void OnClientPutInServer(int client)
{
	// The account or the cookies can be ready before the player is in game.
	Staff_ReadBan(client);
	Owned_Check(client);
}

public void OnClientDisconnect(int client)
{
	Owned_Reset(client);
	Play_ResetClient(client);
	Staff_ResetClient(client);
	Menu_ResetClient(client);
}

public void OnClientCookiesCached(int client)
{
	Staff_ReadBan(client);
}

public void TitanAPI_OnPlayerLoaded(int client, bool fromCache)
{
	Owned_Check(client);
}

public void TitanAPI_OnPlayerSectionUpdated(int client, const char[] section)
{
	if (StrEqual(section, "inventory"))
	{
		Owned_Check(client);
	}
}

public void OnClientSayCommand_Post(int client, const char[] command, const char[] sArgs)
{
	// A private message makes no sound the others can hear (#1967).
	if (!Say_IsHuman(client) || TitanChat_KeepsPrivate(client, sArgs))
	{
		return;
	}
	int sound = Sounds_ByMessage(sArgs);
	if (sound != -1 && !Say_OldPluginRuns())
	{
		Play_Try(client, sound);
	}
}

/** titan-chat asks before "Did you mean": the word of a sound is no wrong command. */
public Action TitanChat_OnUnknownCommand(int client, const char[] word, const char[] line)
{
	return Sounds_ByMessage(line) != -1 || Sounds_ByMessage(line[1]) != -1 ? Plugin_Handled : Plugin_Continue;
}

public void Say_OnMustOwnChanged(ConVar convar, const char[] oldValue, const char[] newValue)
{
	if ((StringToInt(oldValue) != 0) != convar.BoolValue)
	{
		Say_LogStatus();
	}
}

public void Say_OnUnlimitedChanged(ConVar convar, const char[] oldValue, const char[] newValue)
{
	if ((StringToInt(oldValue) != 0) == convar.BoolValue || Say_OldPluginRuns())
	{
		return;
	}
	if (convar.BoolValue)
	{
		Titan_PrintPlainAll("Say sounds are unlimited for everyone for now.");
	}
	else
	{
		Titan_PrintPlainAll("Say sounds have their normal limit again.");
	}
}

public Action Timer_SayStatus(Handle timer)
{
	Say_LogStatus();
	return Plugin_Stop;
}

/** One line for the server log: what plays, and whether every sound can be bought. */
static void Say_LogStatus()
{
	if (Say_OldPluginRuns())
	{
		LogMessage("say sounds: off, because %s still runs on this server", SAY_OLD_PLUGIN);
		return;
	}
	int onSale = 0;
	char itemRef[32];
	int price;
	for (int i = 0; i < g_iSounds; i++)
	{
		if (Say_FindItem(i, itemRef, sizeof(itemRef), price))
		{
			onSale++;
		}
	}
	LogMessage("say sounds: %d sounds, %d in the shop, must own is %s", g_iSounds, onSale, g_cvMustOwn.BoolValue ? "on" : "off");
}

/** Does the third-party plugin still play the sounds here? */
bool Say_OldPluginRuns()
{
	Handle plugin = FindPluginByFile(SAY_OLD_PLUGIN);
	return plugin != null && GetPluginStatus(plugin) == Plugin_Running;
}

bool Say_IsHuman(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client) && !IsFakeClient(client);
}

/** The shop item of a sound: its id and its price in cents. False when the shop does not have it. */
bool Say_FindItem(int sound, char[] itemRef, int maxlen, int &price)
{
	return GetFeatureStatus(FeatureType_Native, "TitanStore_FindItem") == FeatureStatus_Available
		&& TitanStore_FindItem(SAY_ITEM_TYPE, g_sSlug[sound], itemRef, maxlen, price);
}
