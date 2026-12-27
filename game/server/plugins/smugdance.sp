// smugdance: "Smug dance" 0.01 by Moonly Days (https://github.com/moonlydays/TF2_SmugDance, commit 6bf547af):
// !smug plays the Kazotsky Kick with Hat Kid's Smug Dance model and music. Ported to the new syntax for
// titantf/titan#916. Changes:
//   - the player's look is saved and put back (dance/look.sp): with an !mm skin the dancer was invisible (the skin
//     hides the player's own model), and a custom model (an !mm skin, an MvM robot) was lost when the dance ended;
//   - the taunt goes through gamedata tf2.titan, without TF2Items (dance/look.sp); weapons, hats and the canteen are
//     hidden by entity reference and shown again with their own render settings.
//   - the dancer can walk while the dance plays (#1109): the Kazotsky Kick is a moving taunt (taunt move speed 50,
//     turn speed 50 in items_game), and the game's switch for moving during a taunt is kept on for the whole dance;
//     attack or secondary attack ends the dance;
//   - a first join downloads its files only when somebody danced it here in the last 6 hours (titantf/titan#1690). The
//     first dancer is told that it works from the next map on.
// Built by setup.sh when TITAN_HUB_PLUGINS names smugdance; setup-addons.sh installs the model, materials and music
// (game/server/dances.sha256), the same files as the Titan Core pack and the FastDL.
//
// The upstream licence (MIT):
// Copyright (c) 2019 Daniel Basiuc
//
// Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
// documentation files (the "Software"), to deal in the Software without restriction, including without limitation
// the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to
// permit persons to whom the Software is furnished to do so, subject to the following conditions:
//
// The above copyright notice and this permission notice shall be included in all copies or substantial portions of
// the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
// WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
// COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
// OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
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
	name        = "Smug dance",
	author      = "Moonly Days, titan.tf",
	description = "Hat Kid's Smug Dance as a taunt (!smug)",
	version     = TITAN_VERSION,
	url         = "https://github.com/moonlydays/TF2_SmugDance"
};

#define TAUNT_RUSSIAN 1157
#define SMUG_MODEL    "models/ahit_smug_dance/hatkid.mdl"
#define SMUG_MUSIC    "player/hatkid_taunt.wav"

// Not hatkid.dx80.vtx and hatkid.sw.vtx: no player's game reads them (titantf/titan#1690).
static const char g_Files[][] = {
	"models/ahit_smug_dance/hatkid.mdl",
	"models/ahit_smug_dance/hatkid.vvd",
	"models/ahit_smug_dance/hatkid.dx90.vtx",
	"materials/models/a_hat_in_time/hats/hat_kid_base_hat/kidhat.vmt",
	"materials/models/a_hat_in_time/hats/hat_kid_base_hat/kidhat.vtf",
	"materials/models/a_hat_in_time/hats/hat_kid_base_hat/null.vtf",
	"materials/models/a_hat_in_time/hats/hat_kid_base_hat/rose.vmt",
	"materials/models/a_hat_in_time/hats/hat_kid_base_hat/tie.vmt",
	"materials/models/a_hat_in_time/hats/hat_kid_base_hat/tie.vtf",
	"materials/models/ahit_smug_dance/eyes_smug.vmt",
	"materials/models/ahit_smug_dance/eyes_smug.vtf",
	"materials/models/ahit_smug_dance/hatkidbody.vmt",
	"materials/models/ahit_smug_dance/hatkidbody.vtf",
	"materials/models/ahit_smug_dance/hatkidhair.vmt",
	"materials/models/ahit_smug_dance/hatkidhair.vtf",
	"materials/models/ahit_smug_dance/hatkidhair_normal.vtf",
	"materials/models/ahit_smug_dance/hatkidlegs.vmt",
	"materials/models/ahit_smug_dance/mouth_smug.vmt",
	"materials/models/ahit_smug_dance/mouth_smug.vtf",
	"sound/player/hatkid_taunt.wav",
};

bool g_bDancing[MAXPLAYERS + 1];
/** This map's download list has the dance. */
bool g_bOffered;

#include "dance/look.sp"

public void OnPluginStart()
{
	Dance_LoadGameData();
	UsedLately_Load("smugdance");
	RegConsoleCmd("sm_smug", Command_Smug, "Does the Smug Dance.");
	HookEvent("player_spawn", Event_PlayerSpawn);
	HookEvent("player_death", Event_PlayerDeath);
	HookUserMessage(GetUserMessageId("PlayerTauntSoundLoopStart"), Hook_TauntMusic, true);
	AddNormalSoundHook(Hook_Sound);
}

public void OnPluginEnd()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client))
		{
			Smug_Stop(client);
		}
	}
}

public void OnMapStart()
{
	g_bOffered = UsedLately("smug", 6);
	if (!g_bOffered)
	{
		return;
	}
	for (int i = 0; i < sizeof(g_Files); i++)
	{
		AddFileToDownloadsTable(g_Files[i]);
	}
	PrecacheModel(SMUG_MODEL, true);
}

public void OnClientDisconnect(int client)
{
	g_bDancing[client] = false;
	Dance_Forget(client);
}

public Action Command_Smug(int client, int args)
{
	if (client == 0)
	{
		ReplyToCommand(client, "This command is for players in the game.");
		return Plugin_Handled;
	}
	if (g_bDancing[client] || !IsPlayerAlive(client) || TF2_IsPlayerInCondition(client, TFCond_Taunting))
	{
		ReplyToCommand(client, "You can only dance when you are alive, on the ground and not taunting.");
		return Plugin_Handled;
	}
	UsedLately_Mark("smug");
	if (!g_bOffered)
	{
		ReplyToCommand(client, "Nobody danced the Smug Dance here lately, so the others don't have it yet. You can dance it from the next map on.");
		return Plugin_Handled;
	}
	g_bDancing[client] = true;   // before the taunt: its music message may go out while it starts
	if (!Dance_PlayTaunt(client, TAUNT_RUSSIAN))
	{
		g_bDancing[client] = false;
		ReplyToCommand(client, "You can only dance when you are alive, on the ground and not taunting.");
		return Plugin_Handled;
	}
	Dance_Wear(client, SMUG_MODEL, true);
	SetEntProp(client, Prop_Send, "m_nBody", 0);
	return Plugin_Handled;
}

void Smug_Stop(int client, bool newLife = false)
{
	g_bDancing[client] = false;
	Dance_Restore(client, newLife);
}

public void TF2_OnConditionRemoved(int client, TFCond condition)
{
	if (condition == TFCond_Taunting && g_bDancing[client])
	{
		Smug_Stop(client);
	}
}

// Every tick of a dance: walking stays allowed (W/S walk, A/D turn), and an attack ends the dance.
public Action OnPlayerRunCmd(int client, int &buttons, int &impulse, float vel[3], float angles[3], int &weapon)
{
	if (!g_bDancing[client] || !IsPlayerAlive(client))
	{
		return Plugin_Continue;
	}
	if (buttons & (IN_ATTACK | IN_ATTACK2))
	{
		TF2_RemoveCondition(client, TFCond_Taunting);
		return Plugin_Continue;
	}
	if (!GetEntProp(client, Prop_Send, "m_bAllowMoveDuringTaunt"))
	{
		SetEntProp(client, Prop_Send, "m_bAllowMoveDuringTaunt", 1);
	}
	return Plugin_Continue;
}

/** Also after a class change in the spawn room, which is a new life without a death. */
public void Event_PlayerSpawn(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client > 0 && g_bDancing[client])
	{
		Smug_Stop(client, true);
	}
}

public void Event_PlayerDeath(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client > 0 && g_bDancing[client])
	{
		Smug_Stop(client);
	}
}

// The Kazotsky Kick's music is swapped for the Smug Dance's: the game's message is dropped and sent again,
// one frame later, with the other sound.
public Action Hook_TauntMusic(UserMsg msg, BfRead bf, const int[] players, int playersNum, bool reliable, bool init)
{
	int client = bf.ReadByte();
	char sound[PLATFORM_MAX_PATH];
	bf.ReadString(sound, sizeof(sound));
	if (client > 0 && client <= MaxClients && g_bDancing[client] && StrEqual(sound, "music.russian"))
	{
		RequestFrame(Frame_TauntMusic, GetClientUserId(client));
		return Plugin_Handled;
	}
	return Plugin_Continue;
}

public void Frame_TauntMusic(int userid)
{
	int client = GetClientOfUserId(userid);
	if (client == 0 || !g_bDancing[client])
	{
		return;
	}
	BfWrite bf = UserMessageToBfWrite(StartMessageAll("PlayerTauntSoundLoopStart"));
	bf.WriteByte(client);
	bf.WriteString(SMUG_MUSIC);
	EndMessage();
}

// The dancer makes no other sound (voice lines, footsteps) during the dance.
public Action Hook_Sound(int clients[MAXPLAYERS], int &numClients, char sample[PLATFORM_MAX_PATH],
	int &entity, int &channel, float &volume, int &level, int &pitch, int &flags,
	char soundEntry[PLATFORM_MAX_PATH], int &seed)
{
	if (entity > 0 && entity <= MaxClients && g_bDancing[entity])
	{
		return Plugin_Handled;
	}
	return Plugin_Continue;
}
