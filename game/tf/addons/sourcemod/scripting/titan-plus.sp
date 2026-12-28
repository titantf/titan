// titan-plus — Titan+ customisation (docs/game/ARCHITECTURE.md §10.1
// "titan-plus", §16 rows 165–172, 211–212). Replaces the legacy
// titan/plus/** (tag.sp, trail/custom.sp, trail/lost.sp, fakemessage.sp,
// variable.sp; menu.sp was dead code) and is the sole owner of
// titan/command/plus.sp (sm_t / sm_tag / sm_tcolor / sm_pcolor / sm_chatrainbow / sm_ctrail / sm_ctc /
// sm_th / sm_targethud / sm_hudcolor / sm_hudstatus / sm_fakeitem / sm_lt / sm_lost /
// sm_losttrail / sm_losttrails). sm_plus / sm_tplus open the menu of them all.
//
// No SQL: values come from the public snapshot section `plus` (customTitle,
// customTitleColor, chatPrefixColor, chatRainbow*, trailType, trailColor, targetHudColor,
// targetHudStatus, lostTrails.*),
// cached on load / section update. Every change is a `plus.set` event (per-key
// last-write-wins against website edits, Titan+ checked server-side);
// `plus.lostTrails.copy` copies another player's lost trails. Changes apply
// locally at once (legacy behaviour) and are rolled back from the snapshot
// when the server rejects them. Tag entry without arguments uses titan-chat's
// TitanChat_CaptureInput (optional dependency, §10.2). The trail gun (#376) is
// new: right click with a melee weapon launches a random prop (sm_propgun).
//
// Modules (titan-plus/*.sp): globals, effects, color_pure, color, tag, rainbow, hudcolor, trail,
// lost_data, lost_pure, lost, lost_menu, lost_search, lost_presets, disguise, fakeitem, trailgun_models, trailgun,
// menu. The lost trails are free for everyone in part (#1817): the unusual hat effects.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <sdkhooks>
#include <tf2>
#include <tf2_stocks>
#include <ripext>
#include <titan/api>
#include <titan/settings>
#include <titan/common/chat>
#include <titan/version>
#include <titan/common/entity>
#include <titan/common/setting>
#include <titan/common/tag>
#include <titan/common/zone>
#include <titan/menu>
#include <titan/site>
#include <titan/hidden>
#include <titan/rolemenu>
#include <titan/search>
#include <titan/disguise>
#include <titan/lowperf>
#include <titan/events/presentation-gamemodes>
#undef REQUIRE_PLUGIN
#include <tf2attributes>
#include <titan/chat>
#include <titan/modes>
#define REQUIRE_PLUGIN
// Only for this server's copy of the trail gun's on/off choice (trailgun.sp).
#undef REQUIRE_EXTENSIONS
#include <clientprefs>
#define REQUIRE_EXTENSIONS

#include "titan-plus/globals.sp"
#include "titan-plus/effects.sp"
#include "titan-plus/color_pure.sp"
#include "titan-plus/color.sp"
#include "titan-plus/tag.sp"
#include "titan-plus/rainbow.sp"
#include "titan-plus/hudcolor.sp"
#include "titan-plus/trail.sp"
#include "titan-plus/lost_data.sp"
#include "titan-plus/lost_pure.sp"
#include "titan-plus/lost.sp"
#include "titan-plus/lost_presets_pure.sp"
#include "titan-plus/lost_menu.sp"
#include "titan-plus/lost_search.sp"
#include "titan-plus/lost_presets.sp"
#include "titan-plus/disguise.sp"
#include "titan-plus/fakeitem.sp"
#include "titan-plus/trailgun_models.sp"
#include "titan-plus/trailgun.sp"
#include "titan-plus/menu.sp"

public Plugin myinfo =
{
	name = "Titan Plus",
	author = "Titan",
	description = "Titan+ tag, custom trail, target HUD colour, lost trails and trail gun",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	LoadTranslations("common.phrases");
	LogMessage("titan-plus: menu sweep, !plus stays open, trail gun and rainbow rows, !lt presets ask first");
	Tag_Init();
	Rainbow_Init();
	HudColor_Init();
	Trail_Init();
	Lost_Init();
	FakeItem_Init();
	Disguise_Init();
	TrailGun_Init();
	PlusMenu_Init();

	HookEvent("player_spawn", Event_PlayerSpawn);
	HookEvent("player_death", Event_PlayerDeath);
	HookEvent("player_team", Event_PlayerTeam);

	g_bApi = LibraryExists(TITAN_API_LIBRARY);
	g_bChat = LibraryExists("titan-chat");
	g_bAttrib = LibraryExists("tf2attributes");
	for (int client = 1; client <= MaxClients; client++)
	{
		Plus_ResetClient(client);
		Lost_Reset(client);
		if (g_bApi && Plus_IsHuman(client) && TitanAPI_IsPlayerLoaded(client))
		{
			Plus_Load(client);
		}
	}
}

public void OnPluginEnd()
{
	TrailGun_RemoveAll();
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Plus_IsHuman(client))
		{
			Trail_Remove(client);
			Lost_Remove(client);
		}
		Titan_DisguiseReset(client);
	}
}

public void OnMapStart()
{
	Trail_Precache();
	TrailGun_OnMapStart();
}

public void TitanMode_OnChanged(const char[] id, const char[] gamemode)
{
	TrailGun_Update();
}

public void OnPlayerRunCmdPost(int client, int buttons, int impulse, const float vel[3], const float angles[3],
	int weapon, int subtype, int cmdnum, int tickcount, int seed, const int mouse[2])
{
	TrailGun_OnButtons(client, buttons);
}

public void OnConfigsExecuted()
{
	Lost_LogStart();
	TrailGun_Update();
}

public void OnMapEnd()
{
	Lost_LogMap();
}

public void OnLibraryAdded(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = true;
	}
	else if (StrEqual(name, "titan-chat"))
	{
		g_bChat = true;
	}
	else if (StrEqual(name, "tf2attributes"))
	{
		g_bAttrib = true;
	}
}

public void OnLibraryRemoved(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = false;
	}
	else if (StrEqual(name, "titan-chat"))
	{
		g_bChat = false;
	}
	else if (StrEqual(name, "tf2attributes"))
	{
		g_bAttrib = false;
	}
}

public void OnClientDisconnect(int client)
{
	Titan_DisguiseReset(client);
	Trail_Remove(client);
	Lost_Remove(client);
	Tag_CancelCapture(client);
	TrailGun_ResetClient(client);
	Plus_ResetClient(client);
	Lost_Reset(client);
}

public void TitanAPI_OnPlayerLoaded(int client, bool fromCache)
{
	Plus_Load(client);
}

public void TitanAPI_OnPlayerSectionUpdated(int client, const char[] section)
{
	if (StrEqual(section, "plus") || StrEqual(section, "profile"))
	{
		Plus_Load(client);
	}
	else if (StrEqual(section, "settings"))
	{
		Effects_LoadSettings(client);
	}
}

public void TitanAPI_OnEventResult(const char[] eventId, const char[] type, const char[] steamId64,
                                   TitanEventStatus status, const char[] code, JSONObject result)
{
	if ((status == TitanEvent_Applied || status == TitanEvent_Duplicate) && StrEqual(type, TITAN_EV_PLUS_SET))
	{
		// A newer website change of the same value won (last-write-wins, #1166):
		// show the stored value again instead of keeping the local one.
		int owner = g_bApi ? TitanAPI_FindClientBySteamId64(steamId64) : 0;
		if (Plus_HasIgnored(result) && Plus_IsHuman(owner))
		{
			Plus_Reply(owner, "A newer change from the website was kept. Change it again to replace it.");
			TitanAPI_RefreshPlayer(owner, "plus");
		}
		return;
	}
	if (status != TitanEvent_Rejected && status != TitanEvent_Expired && status != TitanEvent_Offline)
	{
		return;
	}
	if (!StrEqual(type, TITAN_EV_PLUS_SET) && !StrEqual(type, TITAN_EV_PLUS_LOST_TRAILS_COPY))
	{
		return;
	}
	int client = g_bApi ? TitanAPI_FindClientBySteamId64(steamId64) : 0;
	if (!Plus_IsHuman(client))
	{
		return;
	}
	if (StrEqual(code, "PLUS_REQUIRED"))
	{
		Plus_Reply(client, "You must be a Titan Plus subscriber to access this command.");
	}
	else
	{
		Plus_Reply(client, "Your change could not be saved. Please try again later.");
	}
	// Roll the optimistic local change back to the stored values.
	TitanAPI_RefreshPlayer(client, "plus");
}

public void Event_PlayerSpawn(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (!Plus_IsHuman(client) || !IsPlayerAlive(client))
	{
		return;
	}
	// Legacy Event_PlayerSpawn (titan/event.sp): custom trail after 0.1 s.
	if (g_Plus[client].trailType > 0)
	{
		CreateTimer(0.1, Timer_CustomTrail, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
	}
	Lost_OnSpawn(client);
}

public void Event_PlayerDeath(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (!Plus_IsHuman(client))
	{
		return;
	}
	Trail_Remove(client);
	Lost_Remove(client);
}

/** Lost trails last until death; a team change ends them too (#331). */
public void Event_PlayerTeam(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (Plus_IsHuman(client))
	{
		Lost_Remove(client);
	}
}

/** A hidden player (titan/hidden.inc, #1446) has no trails; both timers check again before they bring one back. */
public void TF2_OnConditionAdded(int client, TFCond condition)
{
	Titan_DisguiseOnCondition(client, condition, true);
	if (Titan_DisguiseHides(condition))
	{
		Disguise_Hide(client);
	}
	if (!Plus_IsHuman(client) || !IsPlayerAlive(client))
	{
		return;
	}
	if (Titan_HidesCondition(condition))
	{
		Trail_Remove(client);
		Lost_Remove(client);
	}
}

public void TF2_OnConditionRemoved(int client, TFCond condition)
{
	Titan_DisguiseOnCondition(client, condition, false);
	if (!Plus_IsHuman(client) || !IsPlayerAlive(client))
	{
		return;
	}
	if (Titan_HidesCondition(condition))
	{
		if (g_Plus[client].trailType > 0)
		{
			CreateTimer(0.1, Timer_CustomTrail, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
		}
		if (Lost_HasAny(client))
		{
			CreateTimer(0.1, Timer_LostTrail, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
		}
	}
}
