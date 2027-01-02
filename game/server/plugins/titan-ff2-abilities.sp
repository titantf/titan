// titan-ff2-abilities: two Freak Fortress 2 boss abilities without slow motion (titantf/titan#3580).
//
// FF2 Rewrite's rage_matrix_attack and rage_dodge_hitscan set host_timescale, and tell every player's game that
// sv_cheats is on so that it follows. TF2 then gives that player no achievements until they start the game again.
// These two do the same to the fight at the normal speed. A boss config names them with
// "plugin_name" "titan-ff2-abilities"; FF2 finds the plugin by its file name and calls FF2R_OnAbility.
//
//   titan_strike   the enemies are slow, the boss looks at one and presses fire: a leap to them and a hit
//       duration 2.0     seconds that it lasts
//       initial 0.5      seconds before the first strike
//       delay 2.0        seconds between two strikes
//       slow 0.7         how much speed the enemies lose, 0 to 1
//       speed 2012.0     the push of the boss
//       distance 1500.0  how far away an enemy may be
//       damage 850.0
//   titan_dodge    the boss is hard to see and runs, and nothing that is aimed at them hits
//       duration 3.75    seconds that it lasts
//       speed 800.0      the boss's speed, 0 for no change
//
// It also mends four things of FF2 1.3.319 that a config cannot:
//   Epic Scout: takes off the second body that rage_weapon_steal leaves on him (titantf/titan#4298)
//   Seeman: walks again after two rages in a row (titantf/titan#4536)
//   The Blitzkrieg: "critmulti" and the "damage" of his abilities work without the tf_ontakedamage add-on (titantf/titan#4538)
//   The Blitzkrieg: his rockets bounce, turn and split without the Custom Attributes add-on (titantf/titan#4539)
//
// And it slays a boss who presses nothing in the first 15 seconds of a round, so that nobody waits for them (titantf/titan#5304),
// can make some rounds boss vs boss (titantf/titan#7058, boss_vs_boss.sp), and can keep bots behind every person in the
// queue for the boss (titantf/titan#7080, bots_last.sp).
//
// setup-addons.sh builds it into plugins/disabled/freakfortress, map-cfg/freakfortress/vsh_.cfg loads it.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdkhooks>
#include <sdktools>
#include <tf2>
#include <tf2_stocks>
#include <titan/common/tag>
#include <titan/version>

#define SOUND_START "replay/enterperformancemode.wav"
#define SOUND_END "replay/exitperformancemode.wav"
#define GAME_ARENA 4 // m_nGameType

// TF2 Utils and FF2, which vsh_.cfg loads first
native void TF2Util_UpdatePlayerSpeed(int client, bool immediate = false);
native bool TF2Util_IsPointInRespawnRoom(const float position[3], int entity = INVALID_ENT_REFERENCE, bool bRestrictToSameTeam = false);
native void TF2Util_StartLagCompensation(int client);
native void TF2Util_FinishLagCompensation(int client);

native Handle FF2R_GetBossData(int client);
native bool FF2R_EmitBossSound(const int[] clients, int numClients, const char[] key, int boss, const char[] required = NULL_STRING,
	int entity = SOUND_FROM_PLAYER, int channel = SNDCHAN_AUTO, int level = SNDLEVEL_NORMAL, int flags = SND_NOFLAGS,
	float volume = 2.0, int pitch = SNDPITCH_NORMAL, int speakerentity = -1, const float origin[3] = NULL_VECTOR,
	const float dir[3] = NULL_VECTOR, bool updatePos = false, float soundtime = 0.0);

// A value of a boss config, as FF2 keeps it in its StringMap (PackVal of its cfgmap.inc).
enum struct ConfigValue
{
	char text[512];
	Handle section;
	int size;
	int kind;
}

float g_flStrikeUntil[MAXPLAYERS + 1]; // game time, 0 for no strike
float g_flStrikeNext[MAXPLAYERS + 1];
float g_flStrikeDelay[MAXPLAYERS + 1];
float g_flStrikeSpeed[MAXPLAYERS + 1];
float g_flStrikeDistance[MAXPLAYERS + 1];
float g_flStrikeDamage[MAXPLAYERS + 1];
float g_flDodgeUntil[MAXPLAYERS + 1]; // game time, 0 for no dodge
float g_flDodgeSpeed[MAXPLAYERS + 1];

#include "titan-ff2-abilities/afk_boss.sp"
#include "titan-ff2-abilities/blitzkrieg.sp"
#include "titan-ff2-abilities/boss_vs_boss.sp"
#include "titan-ff2-abilities/bots_last.sp"

public Plugin myinfo =
{
	name = "Titan FF2 Abilities",
	author = "Titan",
	description = "Freak Fortress 2 boss abilities that leave the game's speed alone",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		ResetDamage(client);
		if (IsClientInGame(client))
		{
			OnClientPutInServer(client);
		}
	}
	HookEvent("teamplay_round_win", OnRoundWin, EventHookMode_PostNoCopy);
	HookEvent("arena_round_start", AfkBoss_OnRoundStart, EventHookMode_PostNoCopy);
	HookEvent("arena_round_start", Bvb_OnRoundStart, EventHookMode_PostNoCopy);
	Bvb_Start();
	BotsLast_Start();
}

public void OnPluginEnd()
{
	EndAll();
	Bvb_End();
}

public void OnClientPutInServer(int client)
{
	SDKHook(client, SDKHook_OnTakeDamage, OnTakeDamage);
}

public void OnMapStart()
{
	PrecacheSound(SOUND_START);
	PrecacheSound(SOUND_END);
}

public void OnClientDisconnect(int client)
{
	g_bAfkBoss[client] = false;
	ResetDamage(client);
	EndStrike(client, false);
	EndDodge(client, false);
}

void OnRoundWin(Event event, const char[] name, bool dontBroadcast)
{
	AfkBoss_Clear();
	EndAll();
}

void EndAll()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		EndStrike(client, false);
		EndDodge(client, false);
	}
}

/** FF2 calls this for each new boss, and once more when the round starts. */
public void FF2R_OnBossCreated(int client, StringMap boss, bool setup)
{
	SDKUnhook(client, SDKHook_WeaponSwitchPost, OnStealerSwitch);
	if (boss.ContainsKey("rage_weapon_steal"))
	{
		SDKHook(client, SDKHook_WeaponSwitchPost, OnStealerSwitch);
	}
	ConfigValue soul;
	if (boss.GetArray("special_danmaku_soul", soul, sizeof(soul)) && soul.section != null)
	{
		g_flCritMulti[client] = Setting(view_as<StringMap>(soul.section), "critmulti", 1.0);
	}
}

/** FF2 calls this. The client can be gone already. */
public void FF2R_OnBossRemoved(int client)
{
	ResetDamage(client);
	EndStrike(client, false);
	EndDodge(client, false);
	if (IsClientInGame(client))
	{
		SDKUnhook(client, SDKHook_WeaponSwitchPost, OnStealerSwitch);
	}
}

void OnStealerSwitch(int client, int weapon)
{
	RequestFrame(Frame_RemoveOldBody, GetClientUserId(client)); // after FF2's own work at this switch
}

/**
 * With a normal weapon in hand Epic Scout is hidden (m_nRenderFX) and wears his body as a tf_wearable. With his shield
 * in hand FF2 shows his own model again, but its RemoveRenderMode (ff2r_epic_abilities.sp, 1.3.320 too) removes the
 * wearable only when there is none, so one more stays on him each time. A boss who is seen in their own model needs no
 * wearable of that same model; hats and other items have another model, and FF2's body is no real item.
 */
void Frame_RemoveOldBody(int userid)
{
	int client = GetClientOfUserId(userid);
	if (client == 0 || !IsClientInGame(client) || GetEntityRenderFx(client) != RENDERFX_NONE)
	{
		return;
	}
	int model = GetEntProp(client, Prop_Send, "m_nModelIndex");
	int entity = -1;
	while ((entity = FindEntityByClassname(entity, "tf_wearable")) != -1)
	{
		if (GetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity") == client && GetEntProp(entity, Prop_Send, "m_nModelIndex") == model
			&& !GetEntProp(entity, Prop_Send, "m_bInitialized"))
		{
			TF2_RemoveWearable(client, entity);
		}
	}
}

/**
 * FF2 calls this before each ability, of any plugin. rage_explosive_dance holds the boss in place and keeps how they moved before for
 * its end, 4.35 seconds later. A second rage in that time kept "in place" (ff2r_default_abilities.sp, 1.3.319), and
 * Seeman stood there for the rest of the round. Now it finds him walking.
 */
public Action FF2R_OnAbilityPre(int client, const char[] ability, StringMap cfg, bool &result)
{
	if (!result || !IsClientInGame(client))
	{
		return Plugin_Continue;
	}
	if (StrContains(ability, "rage_explosive_dance", false) == 0 && IsPlayerAlive(client) && GetEntityMoveType(client) == MOVETYPE_NONE)
	{
		SetEntityMoveType(client, MOVETYPE_WALK);
	}
	else if (StrContains(ability, "rage_danmaku_condition", false) == 0)
	{
		g_flDamageMulti[client] = Setting(cfg, "damage", 1.0);
		g_flDamageUntil[client] = GetGameTime() + Setting(cfg, "duration", 0.0);
	}
	return Plugin_Continue;
}

/** FF2 calls this for each ability with our plugin_name. */
public void FF2R_OnAbility(int client, const char[] ability, StringMap cfg)
{
	if (!IsClientInGame(client) || !IsPlayerAlive(client))
	{
		return;
	}
	if (StrEqual(ability, "titan_strike", false))
	{
		StartStrike(client, cfg);
	}
	else if (StrEqual(ability, "titan_dodge", false))
	{
		StartDodge(client, cfg);
	}
}

float Setting(StringMap cfg, const char[] key, float normal)
{
	ConfigValue value;
	if (cfg == null || !cfg.GetArray(key, value, sizeof(value)) || value.text[0] == '\0')
	{
		return normal;
	}
	return StringToFloat(value.text);
}

void StartStrike(int client, StringMap cfg)
{
	float now = GetGameTime();
	float duration = Setting(cfg, "duration", 2.0);
	float slow = Setting(cfg, "slow", 0.7);
	g_flStrikeUntil[client] = now + duration;
	g_flStrikeNext[client] = now + Setting(cfg, "initial", 0.5);
	g_flStrikeDelay[client] = Setting(cfg, "delay", 2.0);
	g_flStrikeSpeed[client] = Setting(cfg, "speed", 2012.0);
	g_flStrikeDistance[client] = Setting(cfg, "distance", 1500.0);
	g_flStrikeDamage[client] = Setting(cfg, "damage", 850.0);
	for (int target = 1; target <= MaxClients; target++)
	{
		if (IsEnemy(client, target) && !IsInvulnerable(target))
		{
			TF2_StunPlayer(target, duration, slow, TF_STUNFLAG_SLOWDOWN, client);
		}
	}
	AttachDodgeParticle(client, duration);
	PlayToAll(client, "sound_time_speedup", SOUND_START);
}

void EndStrike(int client, bool sound = true)
{
	if (g_flStrikeUntil[client] == 0.0)
	{
		return;
	}
	g_flStrikeUntil[client] = 0.0;
	if (sound)
	{
		PlayToAll(client, "sound_time_speeddown", SOUND_END);
	}
}

/** The boss's own sound where their config has one. */
void PlayToAll(int client, const char[] key, const char[] normal)
{
	int[] players = new int[MaxClients];
	int count;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientInGame(i) && !IsFakeClient(i))
		{
			players[count++] = i;
		}
	}
	if (count > 0 && (FF2R_GetBossData(client) == null || !FF2R_EmitBossSound(players, count, key, client)))
	{
		EmitSound(players, count, normal);
	}
}

void StartDodge(int client, StringMap cfg)
{
	float duration = Setting(cfg, "duration", 3.75);
	if (g_flDodgeUntil[client] == 0.0)
	{
		SDKHook(client, SDKHook_TraceAttack, OnDodgeTraceAttack);
		SDKHook(client, SDKHook_PreThinkPost, OnDodgeThink);
		SDKHook(client, SDKHook_PostThinkPost, OnDodgeThink);
	}
	g_flDodgeUntil[client] = GetGameTime() + duration;
	g_flDodgeSpeed[client] = Setting(cfg, "speed", 0.0);
	TF2_AddCondition(client, TFCond_Stealthed, duration);
	AttachDodgeParticle(client, duration);
	PlayToAll(client, "sound_time_speedup", SOUND_START);
}

void EndDodge(int client, bool sound = true)
{
	if (g_flDodgeUntil[client] == 0.0)
	{
		return;
	}
	g_flDodgeUntil[client] = 0.0;
	if (IsClientInGame(client))
	{
		SDKUnhook(client, SDKHook_TraceAttack, OnDodgeTraceAttack);
		SDKUnhook(client, SDKHook_PreThinkPost, OnDodgeThink);
		SDKUnhook(client, SDKHook_PostThinkPost, OnDodgeThink);
		TF2_RemoveCondition(client, TFCond_Stealthed);
		TF2Util_UpdatePlayerSpeed(client);
	}
	if (sound)
	{
		PlayToAll(client, "sound_time_speeddown", SOUND_END);
	}
}

Action OnDodgeTraceAttack(int victim, int &attacker, int &inflictor, float &damage, int &damagetype, int &ammotype, int hitbox, int hitgroup)
{
	return Plugin_Handled;
}

/** The game sets a player's speed again and again: ours goes in before they move, and before their game hears of it. */
void OnDodgeThink(int client)
{
	if (g_flDodgeSpeed[client] > 0.0)
	{
		SetEntPropFloat(client, Prop_Send, "m_flMaxspeed", g_flDodgeSpeed[client]);
	}
}

public Action OnPlayerRunCmd(int client, int &buttons, int &impulse, float vel[3], float angles[3])
{
	if (buttons != 0)
	{
		g_bAfkBoss[client] = false;
	}
	float now = GetGameTime();
	if (g_flDodgeUntil[client] != 0.0 && (g_flDodgeUntil[client] < now || !IsPlayerAlive(client)))
	{
		EndDodge(client);
	}
	if (g_flStrikeUntil[client] == 0.0)
	{
		return Plugin_Continue;
	}
	if (g_flStrikeUntil[client] < now || !IsPlayerAlive(client))
	{
		EndStrike(client);
		return Plugin_Continue;
	}
	if (!(buttons & IN_ATTACK))
	{
		return Plugin_Continue;
	}
	// The weapon stays quiet while the strike runs, but swings along with a hit.
	if (g_flStrikeNext[client] < now)
	{
		g_flStrikeNext[client] = now + g_flStrikeDelay[client];
		if (Strike(client, angles))
		{
			return Plugin_Continue;
		}
	}
	buttons &= ~IN_ATTACK;
	return Plugin_Changed;
}

/** The boss leaps where they look. Whether an enemy there was hit. */
bool Strike(int client, const float angles[3])
{
	float eyes[3], end[3], push[3], pos[3];
	GetClientEyePosition(client, eyes);
	TF2Util_StartLagCompensation(client);
	Handle trace = TR_TraceRayFilterEx(eyes, angles, MASK_PLAYERSOLID, RayType_Infinite, Filter_NotSelf, client);
	TF2Util_FinishLagCompensation(client);
	int target = TR_GetEntityIndex(trace);
	TR_GetEndPosition(end, trace);
	delete trace;

	bool near = GetVectorDistance(eyes, end) < g_flStrikeDistance[client];
	end[2] += 100.0;
	SubtractVectors(end, eyes, push);
	NormalizeVector(push, push);
	ScaleVector(push, g_flStrikeSpeed[client]);
	TeleportEntity(client, NULL_VECTOR, NULL_VECTOR, push);

	if (!near || !IsEnemy(client, target) || IsInvulnerable(target))
	{
		return false;
	}
	GetClientAbsOrigin(target, pos);
	if (GameRules_GetProp("m_nGameType") != GAME_ARENA && TF2Util_IsPointInRespawnRoom(pos, target))
	{
		return false;
	}
	SDKHooks_TakeDamage(target, client, client, g_flStrikeDamage[client], _, _, _, _, false);
	// The hit can end the round, and the boss with it.
	if (!IsClientInGame(client) || !IsPlayerAlive(client))
	{
		return true;
	}
	SetEntProp(client, Prop_Send, "m_bDucked", 1);
	SetEntityFlags(client, GetEntityFlags(client) | FL_DUCKING);
	TeleportEntity(client, pos, NULL_VECTOR, NULL_VECTOR);
	return true;
}

bool Filter_NotSelf(int entity, int mask, int client)
{
	return entity != client;
}

bool IsEnemy(int client, int target)
{
	return target > 0 && target <= MaxClients && target != client && IsClientInGame(target) && IsPlayerAlive(target)
		&& GetClientTeam(target) > 1 && GetClientTeam(target) != GetClientTeam(client);
}

bool IsInvulnerable(int client)
{
	return TF2_IsPlayerInCondition(client, TFCond_Ubercharged)
		|| TF2_IsPlayerInCondition(client, TFCond_UberchargedCanteen)
		|| TF2_IsPlayerInCondition(client, TFCond_UberchargedHidden)
		|| TF2_IsPlayerInCondition(client, TFCond_UberchargedOnTakeDamage)
		|| TF2_IsPlayerInCondition(client, TFCond_Bonked)
		|| TF2_IsPlayerInCondition(client, TFCond_HalloweenGhostMode)
		|| GetEntProp(client, Prop_Data, "m_takedamage") == 0;
}

void AttachDodgeParticle(int client, float seconds)
{
	int particle = CreateEntityByName("info_particle_system");
	if (particle == -1)
	{
		return;
	}
	float pos[3];
	GetClientAbsOrigin(client, pos);
	pos[2] += 75.0;
	TeleportEntity(particle, pos, NULL_VECTOR, NULL_VECTOR);
	DispatchKeyValue(particle, "effect_name", TF2_GetClientTeam(client) == TFTeam_Blue ? "scout_dodge_blue" : "scout_dodge_red");
	DispatchSpawn(particle);
	SetVariantString("!activator");
	AcceptEntityInput(particle, "SetParent", client);
	ActivateEntity(particle);
	AcceptEntityInput(particle, "Start");
	char kill[64];
	FormatEx(kill, sizeof(kill), "OnUser1 !self:Kill::%.2f:1", seconds);
	SetVariantString(kill);
	AcceptEntityInput(particle, "AddOutput");
	AcceptEntityInput(particle, "FireUser1");
}
