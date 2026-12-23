// brofist: "[TF2] BROFIST" 1.2.1 by MasterOfTheXP (AlliedModders plugin 3007,
// https://forums.alliedmods.net/showthread.php?p=1728662): every high five becomes a BROFIST, with its own sound,
// screen shake, "BRO... BROFIST" text and a payload style explosion. The thread states no licence; SourceMod plugins
// are GPL-3.0 (game/LICENSE). Ported to the new syntax from the source attached to the thread (brofist.sp) for
// titantf/titan#917. Changes:
//   - the text sprite (16) is only made while every player on the server downloads materials (cl_allowdownload 1 and
//     cl_downloadfilter all or nosounds): an env_sprite goes to every client, and a game without the material
//     crashes (the thread's warning). Otherwise that moment shows the HUD text (4) instead.
//   - the shake is the game's Shake message sent to the bros and the players near them, not the cheat command "shake"
//     run as the initiator once per nearby player (which shook everyone within 750 units that many times).
//   - a missing partner (-1), a scene without an owner, a refused entity spawn (titan-server's edict guard) and a
//     player who left are checked; the overlay is sent without touching the server's command flags.
// Nothing here touches the player's model, so a high five works the same with an !mm skin or robot model (#916).
// The sound and the two materials are in the Titan Core pack and on the FastDL (sound/mstr, materials/mstr);
// configs/titan/content-defaults.txt lists them (titan-server adds them to the downloads table, setup-defaults.sh
// installs them on the server), and this plugin adds them too. Built by setup.sh on every server, and by the plugin
// release (game/scripts/plugin-release.sh). Cvars: docs/game/CONVARS.md.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <sdkhooks>
#include <tf2>
#include <tf2_stocks>
#include <titan/version>

public Plugin myinfo =
{
	name        = "BROFIST",
	author      = "MasterOfTheXP, titan.tf",
	description = "Turns high fives into BROFISTs!",
	version     = TITAN_VERSION,
	url         = "https://forums.alliedmods.net/showthread.php?p=1728662"
};

#define BROFIST_EFFECT_SOUND     (1 << 0)
#define BROFIST_EFFECT_SHAKE     (1 << 1)
#define BROFIST_EFFECT_HUDTEXT   (1 << 2)
#define BROFIST_EFFECT_OVERLAY   (1 << 3)
#define BROFIST_EFFECT_PARTICLE  (1 << 4)
#define BROFIST_EFFECT_EXPLOSION (1 << 5)

#define BROFIST_SOUND "mstr/brofist.mp3"
#define BROFIST_SPRITE_A "materials/mstr/brofist_a.vmt"
#define BROFIST_SPRITE_B "materials/mstr/brofist_b.vmt"

ConVar g_cvEffects;
ConVar g_cvRadius;
ConVar g_cvRadiusAim;

float g_fMaxRadius;
float g_fMaxAimRadius;

Handle g_hHudText;
Handle g_hClearOverlay[MAXPLAYERS + 1];
bool g_bHighFive[MAXPLAYERS + 1];
// cl_allowdownload is not 0 / cl_downloadfilter takes materials ("all", "nosounds"): known only after the answer.
bool g_bDownloadAllowed[MAXPLAYERS + 1];
bool g_bDownloadMaterials[MAXPLAYERS + 1];

public void OnPluginStart()
{
	g_cvEffects = CreateConVar("sm_brofist", "35", "BROFIST effects, add up: 1 sound, 2 screen shake, 4 HUD text, 8 screen overlay, 16 text sprite (only while every player downloads materials, else the HUD text), 32 payload explosion. 0 turns BROFIST off", _, true, 0.0, true, 63.0);
	g_cvRadius = CreateConVar("sm_brofist_radius", "200.0", "Players this close (Hammer units) to one of the bros get the shake, HUD text and overlay too", _, true, 0.0);
	g_cvRadiusAim = CreateConVar("sm_brofist_radius_aim", "750.0", "Players this close (Hammer units) who aim at one of the bros and can see them get the shake, HUD text and overlay too", _, true, 0.0);

	AddNormalSoundHook(SoundHook);
	g_hHudText = CreateHudSynchronizer();

	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientConnected(i))
		{
			OnClientConnected(i);
		}
	}
}

public void OnMapStart()
{
	PrecacheSound(BROFIST_SOUND);
	AddFileToDownloadsTable("sound/" ... BROFIST_SOUND);
	AddFileToDownloadsTable("materials/mstr/brofist_a.vmt");
	AddFileToDownloadsTable("materials/mstr/brofist_a.vtf");
	AddFileToDownloadsTable("materials/mstr/brofist_b.vmt");
	AddFileToDownloadsTable("materials/mstr/brofist_b.vtf");
	PrecacheModel(BROFIST_SPRITE_A);
	PrecacheModel(BROFIST_SPRITE_B);
}

public void OnClientConnected(int client)
{
	g_bHighFive[client] = false;
	g_bDownloadAllowed[client] = false;
	g_bDownloadMaterials[client] = false;
	if (!IsFakeClient(client))
	{
		QueryClientConVar(client, "cl_allowdownload", OnQueryDownload);
		QueryClientConVar(client, "cl_downloadfilter", OnQueryDownload);
	}
}

public void OnQueryDownload(QueryCookie cookie, int client, ConVarQueryResult result, const char[] cvarName, const char[] cvarValue)
{
	if (result != ConVarQuery_Okay || !IsClientConnected(client))
	{
		return;
	}
	if (StrEqual(cvarName, "cl_allowdownload"))
	{
		g_bDownloadAllowed[client] = !StrEqual(cvarValue, "0");
	}
	else
	{
		g_bDownloadMaterials[client] = StrEqual(cvarValue, "all", false) || StrEqual(cvarValue, "nosounds", false);
	}
}

public void OnClientDisconnect(int client)
{
	g_bHighFive[client] = false;
	g_bDownloadAllowed[client] = false;
	g_bDownloadMaterials[client] = false;
}

/** The sprite reaches every client: only safe while every human has (or is downloading) the materials. */
static bool SpriteIsSafe()
{
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientConnected(i) && !IsFakeClient(i) && !(g_bDownloadAllowed[i] && g_bDownloadMaterials[i]))
		{
			return false;
		}
	}
	return true;
}

public void TF2_OnConditionAdded(int partner, TFCond cond)
{
	if (cond != TFCond_Taunting)
	{
		return;
	}
	int effects = g_cvEffects.IntValue;
	if (effects == 0)
	{
		return;
	}
	int initiator = GetEntPropEnt(partner, Prop_Send, "m_hHighFivePartner");
	if (initiator < 1 || initiator > MaxClients || !IsClientInGame(initiator))
	{
		return;
	}
	if (!IsBrofist(initiator, partner))
	{
		return;
	}

	g_fMaxRadius = g_cvRadius.FloatValue;
	g_fMaxAimRadius = g_cvRadiusAim.FloatValue;

	if (effects & BROFIST_EFFECT_SOUND)
	{
		EmitSoundToAll(BROFIST_SOUND, initiator);
	}
	if (effects & BROFIST_EFFECT_SHAKE)
	{
		ShakeScreen(initiator, 1.8);
		ShakeScreen(initiator, 1.8);
		ShakeScreen(initiator, 2.0);
		ShakeScreen(initiator, 2.3);
		ShakeScreen(initiator, 2.6);
	}
	// The sprite falls back to the HUD text: with both on, the HUD text alone stands in.
	bool sprite = (effects & BROFIST_EFFECT_PARTICLE) != 0;
	if ((effects & BROFIST_EFFECT_HUDTEXT) || sprite)
	{
		DelayedText(initiator, 2.2, "BRO", sprite ? BROFIST_SPRITE_A : "");
		DelayedText(initiator, 2.6, "BROFIST", sprite ? BROFIST_SPRITE_B : "");
	}
	if (effects & BROFIST_EFFECT_OVERLAY)
	{
		DelayedText(initiator, 2.2, "", "", "mstr/brofist_a");
		DelayedText(initiator, 2.6, "", "", "mstr/brofist_b");
	}
	if (effects & BROFIST_EFFECT_EXPLOSION)
	{
		CreateTimer(1.8, Timer_Explosion, GetClientUserId(initiator), TIMER_FLAG_NO_MAPCHANGE);
	}
}

public void TF2_OnConditionRemoved(int client, TFCond cond)
{
	if (cond == TFCond_Taunting)
	{
		g_bHighFive[client] = false;
	}
}

public Action SoundHook(int clients[MAXPLAYERS], int &numClients, char sample[PLATFORM_MAX_PATH], int &entity, int &channel,
	float &volume, int &level, int &pitch, int &flags, char soundEntry[PLATFORM_MAX_PATH], int &seed)
{
	if (!(g_cvEffects.IntValue & BROFIST_EFFECT_SOUND) || StrContains(sample, "high_five", false) == -1)
	{
		return Plugin_Continue;
	}
	// The BROFIST sound already plays from the moment the partner joins (TF2_OnConditionAdded): the stock clap of a
	// BROFIST high five is muted instead of being swapped for a second, late copy of it.
	if (entity < 1 || entity > MaxClients || !IsClientInGame(entity))
	{
		return Plugin_Continue;
	}
	int partner = PartnerOf(entity);
	if (partner == 0 || !IsBrofist(entity, partner))
	{
		return Plugin_Continue;
	}
	return Plugin_Stop;
}

/** A high five between these two counts as a BROFIST: one started it and one of them may BROFIST. */
static bool IsBrofist(int initiator, int partner)
{
	if (!g_bHighFive[initiator] && !g_bHighFive[partner])
	{
		return false;
	}
	return CheckCommandAccess(initiator, "brofist", 0, true) || CheckCommandAccess(partner, "brofist", 0, true);
}

public void OnEntityCreated(int entity, const char[] classname)
{
	if (StrEqual(classname, "instanced_scripted_scene", false))
	{
		SDKHook(entity, SDKHook_SpawnPost, OnSceneSpawned);
	}
}

public void OnSceneSpawned(int entity)
{
	int client = GetEntPropEnt(entity, Prop_Data, "m_hOwner");
	if (client < 1 || client > MaxClients)
	{
		return;
	}
	char scene[PLATFORM_MAX_PATH];
	GetEntPropString(entity, Prop_Data, "m_iszSceneFile", scene, sizeof(scene));
	if (StrContains(scene, "hi5", false) != -1 || StrContains(scene, "highfive", false) != -1)
	{
		g_bHighFive[client] = true;
	}
}

public Action Timer_Explosion(Handle timer, any userid)
{
	int client = GetClientOfUserId(userid);
	if (client == 0)
	{
		return Plugin_Stop;
	}
	int particle = CreateEntityByName("info_particle_system");
	if (particle == -1)
	{
		return Plugin_Stop;
	}
	DispatchKeyValue(particle, "effect_name", "cinefx_goldrush");
	float pos[3];
	GetClientAbsOrigin(client, pos);
	TeleportEntity(particle, pos, NULL_VECTOR, NULL_VECTOR);
	DispatchSpawn(particle);
	ActivateEntity(particle);
	AcceptEntityInput(particle, "Start");
	CreateTimer(0.1, Timer_RemoveEnt, EntIndexToEntRef(particle), TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Stop;
}

/** At `time`: the HUD `text`, else the `sprite` (falling back to the text), else the screen `overlay`. */
static void DelayedText(int client, float time, const char[] text, const char[] sprite, const char[] overlay = "")
{
	DataPack pack;
	CreateDataTimer(time, Timer_Show, pack, TIMER_FLAG_NO_MAPCHANGE);
	pack.WriteCell(GetClientUserId(client));
	pack.WriteString(text);
	pack.WriteString(sprite);
	pack.WriteString(overlay);
}

/** The bro's high five partner, or 0 when the high five is over or the partner left. */
static int PartnerOf(int client)
{
	int partner = GetEntPropEnt(client, Prop_Send, "m_hHighFivePartner");
	return partner >= 1 && partner <= MaxClients && IsClientInGame(partner) ? partner : 0;
}

/** The bros themselves, and the players near them or aiming at them. */
static bool SeesBrofist(int i, int client, int partner)
{
	if (i == client || i == partner)
	{
		return true;
	}
	if (g_fMaxRadius <= 0.0 && g_fMaxAimRadius <= 0.0)
	{
		return false;
	}
	return IsClientCloseEnoughToBROFIST(i, client, partner);
}

public Action Timer_Show(Handle timer, DataPack pack)
{
	pack.Reset();
	int client = GetClientOfUserId(pack.ReadCell());
	char text[33], sprite[PLATFORM_MAX_PATH], overlay[PLATFORM_MAX_PATH];
	pack.ReadString(text, sizeof(text));
	pack.ReadString(sprite, sizeof(sprite));
	pack.ReadString(overlay, sizeof(overlay));
	if (client == 0)
	{
		return Plugin_Stop;
	}
	int partner = PartnerOf(client);
	if (partner == 0)
	{
		return Plugin_Stop;
	}
	if (sprite[0] != '\0' && SpriteIsSafe() && ShowSprite(client, sprite) && !(g_cvEffects.IntValue & BROFIST_EFFECT_HUDTEXT))
	{
		return Plugin_Stop;
	}
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!IsClientInGame(i) || IsFakeClient(i) || !SeesBrofist(i, client, partner))
		{
			continue;
		}
		if (overlay[0] != '\0')
		{
			ClientCommand(i, "r_screenoverlay \"%s\"", overlay);
			g_hClearOverlay[i] = CreateTimer(1.0, Timer_ClearOverlay, GetClientUserId(i));
		}
		else if (text[0] != '\0')
		{
			SetHudTextParams(-1.0, 0.6, 1.5, 255, 255, 255, 255);
			ShowSyncHudText(i, g_hHudText, "%s", text);
		}
	}
	return Plugin_Stop;
}

static bool ShowSprite(int client, const char[] material)
{
	int ent = CreateEntityByName("env_sprite");
	if (ent == -1)
	{
		return false;
	}
	DispatchKeyValue(ent, "model", material);
	DispatchKeyValue(ent, "rendermode", "9");
	DispatchKeyValueFloat(ent, "scale", 0.025);
	DispatchSpawn(ent);
	float pos[3];
	GetClientEyePosition(client, pos);
	TeleportEntity(ent, pos, NULL_VECTOR, NULL_VECTOR);
	ActivateEntity(ent);
	CreateTimer(1.5, Timer_RemoveEnt, EntIndexToEntRef(ent), TIMER_FLAG_NO_MAPCHANGE);
	return true;
}

public Action Timer_ClearOverlay(Handle timer, any userid)
{
	int client = GetClientOfUserId(userid);
	if (client != 0 && g_hClearOverlay[client] == timer)
	{
		g_hClearOverlay[client] = null;
		ClientCommand(client, "r_screenoverlay \"\"");
	}
	return Plugin_Stop;
}

static void ShakeScreen(int client, float time)
{
	CreateTimer(time, Timer_Shake, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
}

/** The game's Shake message (what the "shake" command sends): amplitude 25, 150 Hz, 1 second. */
public Action Timer_Shake(Handle timer, any userid)
{
	int client = GetClientOfUserId(userid);
	int partner = client == 0 ? 0 : PartnerOf(client);
	if (partner == 0)
	{
		return Plugin_Stop;
	}
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!IsClientInGame(i) || IsFakeClient(i) || !SeesBrofist(i, client, partner))
		{
			continue;
		}
		BfWrite bf = UserMessageToBfWrite(StartMessageOne("Shake", i, USERMSG_RELIABLE));
		bf.WriteByte(0); // SHAKE_START
		bf.WriteFloat(25.0);
		bf.WriteFloat(150.0);
		bf.WriteFloat(1.0);
		EndMessage();
	}
	return Plugin_Stop;
}

public Action Timer_RemoveEnt(Handle timer, any ref)
{
	int ent = EntRefToEntIndex(ref);
	if (ent > MaxClients && IsValidEntity(ent))
	{
		AcceptEntityInput(ent, "Kill");
	}
	return Plugin_Stop;
}

static bool IsClientCloseEnoughToBROFIST(int client, int broOne, int broTwo)
{
	float pos[3];
	GetClientEyePosition(client, pos);
	for (int i = 1; i <= 2; i++)
	{
		int bro = i == 1 ? broOne : broTwo;
		float broPos[3];
		GetClientEyePosition(bro, broPos);
		float dist = GetVectorDistance(pos, broPos);
		if (dist <= g_fMaxRadius)
		{
			return true;
		}
		if (dist <= g_fMaxAimRadius && IsPositionInSightRange(client, broPos, 30.0) && HasClearSight(client, bro))
		{
			return true;
		}
	}
	return false;
}

// From https://forums.alliedmods.net/showthread.php?t=210080 (as in the original), with its defaults: no distance
// limit, height checked, forward facing.
static bool IsPositionInSightRange(int client, float target[3], float angle)
{
	float clientPos[3], forwardVec[3], toTarget[3], flat[3];
	GetClientEyeAngles(client, forwardVec);
	forwardVec[0] = 0.0;
	forwardVec[2] = 0.0;
	GetAngleVectors(forwardVec, forwardVec, NULL_VECTOR, NULL_VECTOR);
	NormalizeVector(forwardVec, forwardVec);
	GetClientAbsOrigin(client, clientPos);
	flat = target;
	clientPos[2] = 0.0;
	flat[2] = 0.0;
	MakeVectorFromPoints(clientPos, flat, toTarget);
	NormalizeVector(toTarget, toTarget);
	return RadToDeg(ArcCosine(GetVectorDotProduct(toTarget, forwardVec))) <= angle / 2.0;
}

static bool HasClearSight(int client, int target)
{
	float from[3], to[3], dir[3];
	GetClientEyePosition(client, from);
	GetClientAbsOrigin(target, to);
	to[2] += 32.0;
	MakeVectorFromPoints(from, to, dir);
	GetVectorAngles(dir, dir);
	TR_TraceRayFilter(from, dir, MASK_SOLID, RayType_Infinite, TraceRayDontHitSelf, client);
	return TR_GetEntityIndex() == target;
}

public bool TraceRayDontHitSelf(int entity, int mask, any self)
{
	return entity != self;
}
