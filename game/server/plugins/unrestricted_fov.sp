// unrestricted_fov: !fov <n>, a player's own field of view, kept in a client cookie.
// [ANY] Unrestricted FOV 1.2.0 by Dr. McKay, the old titan Hub's plugin, ported to the SourceMod 1.12
// compiler (titantf/titan#593). Its argument parser (easy_commands) is gone: it threw "Tracker stack is
// out of bounds". So is its auto-updater. Same command, cookie and cvars. Built by setup.sh when
// TITAN_HUB_PLUGINS names unrestricted_fov.
// With titan-api loaded (#418), !fov saves the account's `fov` setting instead, which titan-players
// applies on every Titan server; a value still in the cookie moves to the account once.
#pragma semicolon 1
#pragma newdecls required
#include <sourcemod>
#include <sdktools>
#include <clientprefs>
#include <tf2>
#include <tf2_stocks>
#include <titan/common/tag>
#undef REQUIRE_PLUGIN
#undef REQUIRE_EXTENSIONS
#include <titan/api>

#define PLUGIN_VERSION "1.4.1"

Cookie g_hCookie;
ConVar g_cvMin;
ConVar g_cvMax;

public Plugin myinfo =
{
	name        = "[ANY] Unrestricted FOV",
	author      = "Dr. McKay, titan.tf",
	description = "Allows players to choose their own FOV",
	version     = PLUGIN_VERSION,
	url         = "http://www.doctormckay.com"
};

public void OnPluginStart()
{
	LoadTranslations("common.phrases");
	g_hCookie = new Cookie("unrestricted_fov", "Client Desired FOV", CookieAccess_Private);
	g_cvMin = CreateConVar("ufov_min", "20", "Minimum FOV a client can set with the !fov command", _, true, 20.0, true, 180.0);
	g_cvMax = CreateConVar("ufov_max", "130", "Maximum FOV a client can set with the !fov command", _, true, 20.0, true, 180.0);

	RegConsoleCmd("sm_fov", Command_Fov, "Set your field of view: sm_fov <number>, 0 = your game's own");
	HookEvent("player_spawn", Event_PlayerSpawn);
}

// Plugin_Stop, not Plugin_Handled: Classic Movement (Surf and Bunny Hop maps) has its own sm_fov, and
// SourceMod runs every plugin's command until one stops. It loads later, so this one is first.
public Action Command_Fov(int client, int args)
{
	if (client == 0)
	{
		ReplyToCommand(client, "%s%t", TITAN_TAG_PLAIN, "Command is in-game only");
		return Plugin_Stop;
	}

	char arg[12];
	int fov;
	if (args != 1 || !GetCmdArg(1, arg, sizeof(arg)) || StringToIntEx(arg, fov) != strlen(arg))
	{
		ReplyToCommand(client, "%sUsage: !fov <%d-%d>, or !fov 0 to reset it.", TITAN_TAG_PLAIN, g_cvMin.IntValue, g_cvMax.IntValue);
		return Plugin_Stop;
	}
	if (fov != 0 && (fov < g_cvMin.IntValue || fov > g_cvMax.IntValue))
	{
		ReplyToCommand(client, "%sYou can set an FOV from %d to %d.", TITAN_TAG_PLAIN, g_cvMin.IntValue, g_cvMax.IntValue);
		return Plugin_Stop;
	}
	if (TitanFov(client))
	{
		TitanAPI_SetSetting(client, "fov", fov);
		if (fov == 0)
		{
			QueryClientConVar(client, "fov_desired", OnFovQueried);
			ReplyToCommand(client, "%sYour FOV has been reset on every server.", TITAN_TAG_PLAIN);
		}
		else
		{
			SetFov(client, fov);
			ReplyToCommand(client, "%sYour FOV has been set to %d on every server.", TITAN_TAG_PLAIN, fov);
		}
		return Plugin_Stop;
	}
	if (!AreClientCookiesCached(client))
	{
		ReplyToCommand(client, "%sThis command is currently unavailable. Please try again later.", TITAN_TAG_PLAIN);
		return Plugin_Stop;
	}

	if (fov == 0)
	{
		g_hCookie.Set(client, "");
		QueryClientConVar(client, "fov_desired", OnFovQueried);
		ReplyToCommand(client, "%sYour FOV has been reset.", TITAN_TAG_PLAIN);
		return Plugin_Stop;
	}
	if (fov < g_cvMin.IntValue || fov > g_cvMax.IntValue)
	{
		ReplyToCommand(client, "%sYou can set an FOV from %d to %d.", TITAN_TAG_PLAIN, g_cvMin.IntValue, g_cvMax.IntValue);
		return Plugin_Stop;
	}

	IntToString(fov, arg, sizeof(arg));
	g_hCookie.Set(client, arg);
	SetFov(client, fov);
	ReplyToCommand(client, "%sYour FOV has been set to %d on this server.", TITAN_TAG_PLAIN, fov);
	return Plugin_Stop;
}

public void Event_PlayerSpawn(Event event, const char[] name, bool dontBroadcast)
{
	ApplyCookie(GetClientOfUserId(event.GetInt("userid")));
}

// The game resets the FOV after a teleporter and after a scope.
public void TF2_OnConditionAdded(int client, TFCond condition)
{
	if (condition == TFCond_TeleportedGlow)
	{
		ApplyCookie(client);
	}
}

public void TF2_OnConditionRemoved(int client, TFCond condition)
{
	if (condition == TFCond_Zoomed)
	{
		ApplyCookie(client);
	}
}

/** titan-api has the player's settings: the account's `fov` setting is the one to use. */
bool TitanFov(int client)
{
	return LibraryExists(TITAN_API_LIBRARY) && TitanAPI_IsPlayerLoaded(client);
}

void ApplyCookie(int client)
{
	if (client < 1 || !IsClientInGame(client) || IsFakeClient(client) || !AreClientCookiesCached(client))
	{
		return;
	}
	char value[12];
	g_hCookie.Get(client, value, sizeof(value));
	int fov = StringToInt(value);
	if (TitanFov(client))
	{
		// titan-players applies the setting; a cookie value moves to the account once.
		int saved;
		if (value[0] != '\0' && fov >= g_cvMin.IntValue && fov <= g_cvMax.IntValue
			&& TitanAPI_GetSetting(client, "fov", saved) && saved == 0)
		{
			TitanAPI_SetSetting(client, "fov", fov);
			SetFov(client, fov);
		}
		if (value[0] != '\0')
		{
			g_hCookie.Set(client, "");
		}
		return;
	}
	if (fov >= g_cvMin.IntValue && fov <= g_cvMax.IntValue)
	{
		SetFov(client, fov);
	}
}

// While a Sniper is scoped in, only the default changes: the scope keeps its zoom.
void SetFov(int client, int fov)
{
	SetEntProp(client, Prop_Send, "m_iDefaultFOV", fov);
	if (!TF2_IsPlayerInCondition(client, TFCond_Zoomed))
	{
		SetEntProp(client, Prop_Send, "m_iFOV", fov);
	}
}

public void OnFovQueried(QueryCookie cookie, int client, ConVarQueryResult result, const char[] cvarName, const char[] cvarValue)
{
	int fov = StringToInt(cvarValue);
	if (result == ConVarQuery_Okay && fov > 0 && IsClientInGame(client))
	{
		SetFov(client, fov);
	}
}
