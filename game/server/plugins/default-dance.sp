// default-dance: "[TF2] Default Dance" 1.0.0 by ShadowMarioBR (AlliedModders,
// https://forums.alliedmods.net/showthread.php?p=2622494): the Default Dance as a taunt, !defaultdance or !dd.
// Credits from that thread: the models and music are DNWS's Scout Default Dance mod and its ports to every class;
// the taunt code is FlaminSarge's (Taunt'em). The thread states no licence; SourceMod plugins are GPL-3.0
// (game/LICENSE). Ported to the new syntax from the source attached to the thread (its last attachment) for
// titantf/titan#916. Changes:
//   - the slower gesture speed (attribute "gesture speed increase") is set with VScript, not tf2attributes, which
//     has no 64-bit build: the old binary could not load on the 64-bit servers. The taunt goes through gamedata
//     tf2.titan, without TF2Items (dance/look.sp);
//   - the player's look is saved and put back (dance/look.sp): with an !mm skin the dancer was invisible, and a
//     custom model (an !mm skin, an MvM robot) was lost when the dance ended;
//   - bots dance after a kill by calling the dance, not by typing "/defaultdance" in chat;
//   - a first join downloads only the models of the classes that danced here in the last 6 hours (titantf/titan#1690). A
//     player of another class is told that the dance works from the next map on.
// Built by setup.sh when TITAN_HUB_PLUGINS names default-dance; setup-addons.sh installs the models and music
// (game/server/dances.sha256), the same files as the Titan Core pack and the FastDL.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <tf2>
#include <tf2_stocks>
#include <titan/version>
#include <titan/common/used-lately>

public Plugin myinfo =
{
	name        = "[TF2] Default Dance",
	author      = "ShadowMarioBR, titan.tf",
	description = "Dance Fortnite's most known emote, now in Team Fortress 2!",
	version     = TITAN_VERSION,
	url         = "https://forums.alliedmods.net/showthread.php?p=2622494"
};

#define TAUNT_LAUGH  463
#define DANCE_MUSIC  "tf2_fdd/music.wav"
#define DANCE_TIME   7.4

// Per TFClassType (scout 1 ... engineer 9): the dance model and the gesture speed that fits the music.
static const char g_ClassName[][] = { "", "scout", "sniper", "soldier", "demo", "medic", "heavy", "pyro", "spy", "engineer" };
static const float g_Speed[] = { 1.0, 0.67, 0.47, 0.67, 0.71, 0.67, 0.67, 0.67, 0.89, 0.47 };
// Not dx80.vtx and sw.vtx: no player's game reads them (titantf/titan#1690).
static const char g_ModelFiles[][] = { "dx90.vtx", "mdl", "phy", "vvd" };

ConVar g_cvBots;
Handle g_hStop[MAXPLAYERS + 1];
bool g_bDancing[MAXPLAYERS + 1];
/** This map's download list has the class's model. */
bool g_bOffered[sizeof(g_ClassName)];

#include "dance/look.sp"

public void OnPluginStart()
{
	Dance_LoadGameData();
	UsedLately_Load("default-dance");
	g_cvBots = CreateConVar("sm_defaultdance_bots", "5", "Chance in percent that a bot dances after a kill, 0 for never.",
		_, true, 0.0, true, 100.0);
	RegConsoleCmd("sm_defaultdance", Command_Dance, "Does the Default Dance.");
	RegConsoleCmd("sm_dd", Command_Dance, "Does the Default Dance.");
	HookEvent("player_death", Event_PlayerDeath);
	HookEvent("player_spawn", Event_PlayerSpawn);
	HookEvent("player_changeclass", Event_PlayerSpawn);
	AddNormalSoundHook(Hook_Sound);
}

public void OnPluginEnd()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client))
		{
			Dance_Stop(client, true);
		}
	}
}

public void OnMapStart()
{
	char path[PLATFORM_MAX_PATH];
	bool music;
	for (int c = 1; c < sizeof(g_ClassName); c++)
	{
		g_bOffered[c] = UsedLately(g_ClassName[c], 6);
		if (!g_bOffered[c])
		{
			continue;
		}
		music = true;
		for (int f = 0; f < sizeof(g_ModelFiles); f++)
		{
			FormatEx(path, sizeof(path), "models/tf2_fdd/%s.%s", g_ClassName[c], g_ModelFiles[f]);
			AddFileToDownloadsTable(path);
		}
		FormatEx(path, sizeof(path), "models/tf2_fdd/%s.mdl", g_ClassName[c]);
		PrecacheModel(path, true);
	}
	if (music)
	{
		AddFileToDownloadsTable("sound/" ... DANCE_MUSIC);
		PrecacheSound(DANCE_MUSIC, true);
	}
}

public void OnClientDisconnect(int client)
{
	delete g_hStop[client];
	g_bDancing[client] = false;
	Dance_Forget(client);
}

public Action Command_Dance(int client, int args)
{
	if (client == 0)
	{
		ReplyToCommand(client, "This command is for players in the game.");
		return Plugin_Handled;
	}
	if (!Dance_Start(client))
	{
		ReplyToCommand(client, "You can only dance when you are alive, on the ground and not taunting.");
	}
	return Plugin_Handled;
}

/** False when the player can't dance now. */
bool Dance_Start(int client)
{
	int cls = view_as<int>(TF2_GetPlayerClass(client));
	if (g_bDancing[client] || !IsPlayerAlive(client) || cls < 1 || cls >= sizeof(g_ClassName)
		|| TF2_IsPlayerInCondition(client, TFCond_Taunting) || !(GetEntityFlags(client) & FL_ONGROUND))
	{
		return false;
	}
	if (!IsFakeClient(client))
	{
		UsedLately_Mark(g_ClassName[cls]);
	}
	if (!g_bOffered[cls])
	{
		if (!IsFakeClient(client))
		{
			PrintToChat(client, "Nobody danced the Default Dance with this class here lately, so the others don't have it yet. You can dance it from the next map on.");
		}
		return true;
	}
	char model[PLATFORM_MAX_PATH];
	FormatEx(model, sizeof(model), "models/tf2_fdd/%s.mdl", g_ClassName[cls]);
	Dance_Wear(client, model, false);
	Dance_GestureSpeed(client, g_Speed[cls]);
	if (!Dance_PlayTaunt(client, TAUNT_LAUGH))
	{
		Dance_GestureSpeed(client, 1.0);
		Dance_Restore(client);
		return false;
	}
	g_bDancing[client] = true;
	float origin[3];
	GetClientAbsOrigin(client, origin);
	EmitSoundToAll(DANCE_MUSIC, client, _, _, _, _, _, client, origin);
	g_hStop[client] = CreateTimer(DANCE_TIME, Timer_Stop, GetClientUserId(client));
	return true;
}

/** The slower gesture speed for the dance (1.0: back to normal). VScript, so 64-bit servers need no tf2attributes. */
void Dance_GestureSpeed(int client, float speed)
{
	char code[96];
	if (speed == 1.0)
	{
		strcopy(code, sizeof(code), "self.RemoveCustomAttribute(\"gesture speed increase\")");
	}
	else
	{
		FormatEx(code, sizeof(code), "self.AddCustomAttribute(\"gesture speed increase\", %.2f, -1)", speed);
	}
	SetVariantString(code);
	AcceptEntityInput(client, "RunScriptCode");
}

/** Ends the dance: normal gesture speed, the player's look back. stopMusic when it ends early, newLife after a spawn. */
void Dance_Stop(int client, bool stopMusic, bool newLife = false)
{
	delete g_hStop[client];
	if (!g_bDancing[client])
	{
		Dance_Restore(client, newLife);
		return;
	}
	g_bDancing[client] = false;
	if (stopMusic)
	{
		StopSound(client, SNDCHAN_AUTO, DANCE_MUSIC);
	}
	Dance_GestureSpeed(client, 1.0);
	Dance_Restore(client, newLife);
}

public Action Timer_Stop(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (client > 0)
	{
		g_hStop[client] = null;
		Dance_Stop(client, false);
	}
	return Plugin_Stop;
}

public void TF2_OnConditionRemoved(int client, TFCond condition)
{
	if (condition == TFCond_Taunting && g_bDancing[client])
	{
		Dance_Stop(client, false);
	}
}

/** Also player_changeclass, which comes before the new class spawns. */
public void Event_PlayerSpawn(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client > 0 && g_bDancing[client])
	{
		Dance_Stop(client, true, StrEqual(name, "player_spawn"));
	}
}

public void Event_PlayerDeath(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	int attacker = GetClientOfUserId(event.GetInt("attacker"));
	if (client > 0 && g_bDancing[client])
	{
		Dance_Stop(client, true);
	}
	if (attacker > 0 && attacker != client && IsFakeClient(attacker) && IsPlayerAlive(attacker)
		&& GetRandomInt(1, 100) <= g_cvBots.IntValue)
	{
		Dance_Start(attacker);
	}
}

public Action Hook_Sound(int clients[MAXPLAYERS], int &numClients, char sample[PLATFORM_MAX_PATH],
	int &entity, int &channel, float &volume, int &level, int &pitch, int &flags,
	char soundEntry[PLATFORM_MAX_PATH], int &seed)
{
	// The laugh taunt's own voice line stays quiet under the music.
	if (entity > 0 && entity <= MaxClients && g_bDancing[entity] && StrContains(sample, "_Laugh", false) != -1)
	{
		return Plugin_Stop;
	}
	return Plugin_Continue;
}
