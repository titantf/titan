// titan-admin — roles, bans and staff tools of the server-admin domain
// (docs/game/ARCHITECTURE.md §4.5, §7.5, §9.3 item 7, §10.1).
//
// - roles: `OnClientPreAdminCheck` waits (≤ 3 s) for the player's `roles`
//   snapshot section, applies SourceMod flags/immunity/group, then calls
//   `NotifyPostAdminCheck`; updates are re-applied live (legacy role.sp);
// - bans: the website ban (`bans` section, or the cached copy) is enforced at
//   join and on every update. Without a ban answer the player joins,
//   `admin.log {kind: banCheckSkipped}` is queued and the lookup is retried
//   with backoff; a dev-trust server refuses players outside its dev list;
// - in-game bans/unbans become `admin.ban` / `admin.unban` events (official
//   servers only): the SourceBans++ `SBPP_OnBanPlayer` mirror until SBPP is
//   retired, and the basebans `OnBanClient`/`OnBanIdentity`/`OnRemoveBan`
//   forwards after cutover. Ban hammer announcement (legacy titan/event.sp);
// - StAC anti-cheat bans and IP bans (`sm_banip`) go to the website too; a
//   banned address is refused at connect, also while the API is down (#673);
// - staff actions logged with `LogAction` become `admin.log` (OnLogAction),
//   with `action` set for mutes, gags, silences, kicks and `sm_warn` (#1164);
// - strikes (`sm_strike`, "Give a strike" in the admin menu) become
//   `admin.strike`; the website counts them and bans at the limit (#221);
// - `admin.presence` every 5 minutes: the staff in game and their active
//   seconds, for admin XP (#1164, presence.sp);
// - Titan+ expiry reminder at round end (legacy role.sp);
// - admin commands of legacy titan/admin/* and sm_hiddenurl;
// - `sm_extendvote` starts a vote to extend the map (#176, extend.sp);
// - `sm_forcertd` cannot force an RTD perk listed in `sm_rtd2_disabled` (#728),
//   also when the query finds it by a tag or id (RTD2_CanForcePerk, #135).
//
// Persistence only through titan-api (snapshot sections + events). No SQL.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#undef REQUIRE_PLUGIN
#include <titan/chat>
#define REQUIRE_PLUGIN
#include <sdktools>
#include <tf2>
#include <tf2_stocks>
#include <ripext>
#include <titan/api>
#include <titan/version>
#include <titan/common/zone>
#include <titan/events/server-admin>
#include <titan/common/chat>
#include <titan/common/entity>
#include <titan/common/motd>

#undef REQUIRE_PLUGIN
#include <adminmenu>
#include <sourcebanspp>
#include <titan/afk>
#define REQUIRE_PLUGIN

#include "titan-api/sha256.sp"
#include "titan-admin/globals.sp"
#include "titan-admin/steamid.sp"
#include "titan-admin/roles.sp"
#include "titan-admin/bans.sp"
#include "titan-admin/ipbans.sp"
#include "titan-admin/anticheat.sp"
#include "titan-admin/log.sp"
#include "titan-admin/plus.sp"
#include "titan-admin/commands.sp"
#include "titan-admin/warn.sp"
#include "titan-admin/strike.sp"
#include "titan-admin/extend.sp"
#include "titan-admin/presence.sp"
#include "titan-admin/rtdguard.sp"
#if defined TITAN_LIVETEST
#include <titan/test>
#include "titan-admin/livetest.sp"
#endif

public Plugin myinfo =
{
	name = "Titan Admin",
	author = "Titan",
	description = "Roles and bans from the website, ban mirroring, staff action log and presence, admin commands",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int err_max)
{
	RtdGuard_AskPluginLoad();
	Extend_AskPluginLoad();
	return APLRes_Success;
}

public void OnPluginStart()
{
	LoadTranslations("common.phrases");
	Roles_Init();
	IpBans_Init();
	Anticheat_Init();
	Plus_Init();
	AdminCommands_Init();
	Warn_Init();
	Strike_Init();
	Extend_Init();
	Presence_Init();
	RtdGuard_Init();
#if defined TITAN_LIVETEST
	LiveTest_Init();
#endif
	AutoExecConfig(true, "titan-admin");
}

public void OnAllPluginsLoaded()
{
	g_bApi = LibraryExists(TITAN_API_LIBRARY);
	g_bSbpp = LibraryExists(SBPP_LIBRARY);
	g_bIdle = LibraryExists(IDLE_LIBRARY);
	Strike_FindAdminMenu();
	// Late load: players already in game get their roles and ban check now.
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Admin_IsHuman(client) && g_bApi && TitanAPI_IsPlayerLoaded(client))
		{
			Roles_Apply(client);
			Bans_Check(client, false);
			IpBans_Check(client);
		}
	}
}

public void OnLibraryAdded(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = true;
	}
	else if (StrEqual(name, SBPP_LIBRARY))
	{
		g_bSbpp = true;
	}
	else if (StrEqual(name, IDLE_LIBRARY))
	{
		g_bIdle = true;
	}
}

public void OnLibraryRemoved(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = false;
	}
	else if (StrEqual(name, SBPP_LIBRARY))
	{
		g_bSbpp = false;
	}
	else if (StrEqual(name, IDLE_LIBRARY))
	{
		g_bIdle = false;
	}
	else if (StrEqual(name, ADMINMENU_LIBRARY))
	{
		Strike_AdminMenuGone();
	}
}

public void OnClientConnected(int client)
{
	Roles_Reset(client);
	Bans_Reset(client);
	Presence_Reset(client);
	Strike_Reset(client);
}

public void OnClientDisconnect(int client)
{
	Roles_Reset(client);
	Bans_Reset(client);
	Presence_Reset(client);
	Strike_Reset(client);
}

public void OnClientPostAdminCheck(int client)
{
	// Without titan-api no ban check can run: the player joins, and the gap is
	// logged so it shows in the error log.
	if (!g_bApi && Admin_IsHuman(client))
	{
		LogError("banCheckSkipped: titan-api is not loaded, %L joined without a ban check", client);
	}
	IpBans_Check(client);
}

public Action OnClientPreAdminCheck(int client)
{
	return Roles_OnPreAdminCheck(client);
}

public void OnRebuildAdminCache(AdminCachePart part)
{
	if (part == AdminCache_Admins)
	{
		Roles_OnAdminCacheRebuilt();
	}
}

public void TitanAPI_OnBootstrap()
{
	IpBans_OnBootstrap();
}

public void TitanAPI_OnNotice(int client, const char[] kind, JSONObject data)
{
	if (StrEqual(kind, STRIKE_NOTICE))
	{
		Strike_OnNotice(client, data);
	}
}

public void TitanAPI_OnPlayerLoaded(int client, bool fromCache)
{
	Roles_OnPlayerLoaded(client);
}

public void TitanAPI_OnPlayerSectionUpdated(int client, const char[] section)
{
	if (StrEqual(section, "roles"))
	{
		Roles_Apply(client);
	}
	else if (StrEqual(section, "bans"))
	{
		Bans_Check(client, false);
	}
}
