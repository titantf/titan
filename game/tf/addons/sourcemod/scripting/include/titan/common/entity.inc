// Shared entity/player stocks (ported from titan/stock/entity.sp, player.sp).
// FROZEN for domains (docs/game/ARCHITECTURE.md §10.1.1).
#if defined _titan_common_entity_included
 #endinput
#endif
#define _titan_common_entity_included

#include <sdktools>

/**
 * Edicts kept free below GetMaxEntities() for the map and the game: cosmetic
 * and loot spawns stop there (400 free = 1648 of 2048; Titan_EntityRoom()
 * also counts the recently freed edicts as used). It must stay above the
 * edict watchdog's EDICTS_BLOCK_MARGIN (titan-server/edicts.sp, 256): that
 * room is for the classes the watchdog never refuses (players' items,
 * scenes, map entities). The old 148 (1900 of 2048) let loot fill it, and a full x1000
 * server crashed with "ED_Alloc: no free edicts" within minutes (#39). The
 * limit is never hard-coded, so a raise of the engine's edict limit needs no
 * code change.
 */
#define TITAN_ENTITY_RESERVE 400

/**
 * Size of a per-entity array (indexed by entity index). Pawn sizes globals at
 * compile time; Titan_EntitySlotsCheck() logs at map start when the engine
 * allows more edicts than this, and Titan_EntSlot() keeps every index inside.
 */
#define TITAN_ENTITY_SLOTS 2049

stock bool Titan_IsValidClient(int client, bool allowBots = true)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client)
		&& (allowBots || !IsFakeClient(client)) && !IsClientSourceTV(client) && !IsClientReplay(client);
}

stock bool Titan_IsValidEnt(int entity)
{
	return entity > MaxClients && IsValidEntity(entity) && IsValidEdict(entity);
}

/**
 * True for any spawned non-player entity, including the ones clients never see
 * (env_shake, game_text_tf). CreateEntityByName returns those as a negative
 * reference, which Titan_IsValidEnt() rejects.
 */
stock bool Titan_IsValidServerEnt(int entity)
{
	return (entity > MaxClients || entity < -1) && IsValidEntity(entity);
}

/**
 * Edicts in use besides the world and the player slots. Counted one by one (0.13 ms): the engine's own
 * GetEntityCount() no longer agreed with this after RemoveEdict() in test-titan-server-net (#3971), and the
 * limits that keep a server alive hang on it.
 */
stock int Titan_GetEntityCount()
{
	int count = 0;
	int max = GetMaxEntities();
	for (int i = MaxClients + 1; i < max; i++)
	{
		if (IsValidEdict(i))
		{
			count++;
		}
	}
	return count;
}

/**
 * Edicts freed in about the last second. The engine hands a freed edict out
 * again only after that, so they still count against the limit (#730).
 * titan-server publishes the number; 0 when it is not loaded.
 */
stock int Titan_LockedEdicts()
{
	ConVar locked = FindConVar("titan_edicts_locked");
	return locked == null ? 0 : locked.IntValue;
}

/** More than `reserve` edicts are still free below the engine's limit, counting recently freed ones as used. */
stock bool Titan_EntityRoom(int reserve = TITAN_ENTITY_RESERVE)
{
	return GetMaxEntities() - Titan_GetEntityCount() - Titan_LockedEdicts() > reserve;
}

stock bool Titan_CanSpawnEntity()
{
	return Titan_EntityRoom(TITAN_ENTITY_RESERVE);
}

/** `entity` is a non-player entity index that fits a TITAN_ENTITY_SLOTS array. */
stock bool Titan_EntSlot(int entity)
{
	return entity > MaxClients && entity < TITAN_ENTITY_SLOTS;
}

/** One past the last entity index that is both an edict and a TITAN_ENTITY_SLOTS slot. */
stock int Titan_EntityEnd()
{
	int max = GetMaxEntities();
	return max < TITAN_ENTITY_SLOTS ? max : TITAN_ENTITY_SLOTS;
}

/** Logs when the engine allows more edicts than TITAN_ENTITY_SLOTS (raise it and rebuild). */
stock void Titan_EntitySlotsCheck()
{
	int max = GetMaxEntities();
	if (max > TITAN_ENTITY_SLOTS)
	{
		LogError("The engine allows %d edicts but per-entity arrays hold %d: raise TITAN_ENTITY_SLOTS and rebuild", max, TITAN_ENTITY_SLOTS);
	}
}

stock bool Titan_VectorsEqual(const float a[3], const float b[3])
{
	return a[0] == b[0] && a[1] == b[1] && a[2] == b[2];
}

/** Parent `child` to `parent`, optionally to an attachment ("head", "flag", "muzzle"…). */
stock void Titan_SetParent(int parent, int child, const char[] attachment = "", const float offset[3] = NULL_VECTOR)
{
	SetVariantString("!activator");
	AcceptEntityInput(child, "SetParent", parent, child);
	if (attachment[0] == '\0')
	{
		return;
	}
	SetVariantString(attachment);
	if (!IsNullVector(offset))
	{
		TeleportEntity(child, offset, NULL_VECTOR, NULL_VECTOR);
		AcceptEntityInput(child, "SetParentAttachmentMaintainOffset", parent, child);
	}
	else
	{
		AcceptEntityInput(child, "SetParentAttachment", parent, child);
	}
}

/**
 * Hold `prop` on the bones of `parent`. `effects` holds EF_BONEMERGE (1). Players' PCs merge a prop only while its move
 * type is NONE; a spawned prop_dynamic has PUSH, and the parent alone leaves it (#1671, #3175).
 */
stock void Titan_MergeOnto(int parent, int prop, int effects, const char[] attachment = "")
{
	Titan_SetParent(parent, prop, attachment);
	SetEntityMoveType(prop, MOVETYPE_NONE);
	SetEntProp(prop, Prop_Send, "m_fEffects", GetEntProp(prop, Prop_Send, "m_fEffects") | effects);
}

/** Has `prop` all that players' PCs need to draw it on the bones of `parent`? */
stock bool Titan_IsMerged(int parent, int prop)
{
	return GetEntPropEnt(prop, Prop_Send, "moveparent") == parent && GetEntityMoveType(prop) == MOVETYPE_NONE
		&& (GetEntProp(prop, Prop_Send, "m_fEffects") & 1) != 0;
}

stock float Titan_GetDistance(int a, int b)
{
	float pa[3], pb[3];
	GetEntPropVector(a, Prop_Send, "m_vecOrigin", pa);
	GetEntPropVector(b, Prop_Send, "m_vecOrigin", pb);
	return GetVectorDistance(pa, pb);
}

stock void Titan_ScreenShake(int client, float intensity = 30.0, float duration = 10.0, float frequency = 3.0)
{
	BfWrite bf = UserMessageToBfWrite(StartMessageOne("Shake", client));
	if (bf == null)
	{
		return;
	}
	bf.WriteByte(0);
	bf.WriteFloat(intensity);
	bf.WriteFloat(duration);
	bf.WriteFloat(frequency);
	EndMessage();
}

/** Human players in game (optionally only on `team`, -1 = any). */
stock int Titan_CountPlayers(int team = -1, bool aliveOnly = false, bool includeBots = false)
{
	int count = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Titan_IsValidClient(i, includeBots) && (team == -1 || GetClientTeam(i) == team)
			&& (!aliveOnly || IsPlayerAlive(i)))
		{
			count++;
		}
	}
	return count;
}

/** Random in-game player (0 when none). */
stock int Titan_GetRandomPlayer(int team = -1, bool aliveOnly = false, bool includeBots = false)
{
	int candidates[MAXPLAYERS + 1];
	int count = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Titan_IsValidClient(i, includeBots) && (team == -1 || GetClientTeam(i) == team)
			&& (!aliveOnly || IsPlayerAlive(i)))
		{
			candidates[count++] = i;
		}
	}
	return count == 0 ? 0 : candidates[GetRandomInt(0, count - 1)];
}

/** Kill an entity later by reference (safe across index reuse). */
stock void Titan_KillEntityIn(int entity, float seconds)
{
	if (!Titan_IsValidServerEnt(entity))
	{
		return;
	}
	char output[64];
	Format(output, sizeof(output), "OnUser1 !self:Kill::%.2f:1", seconds);
	SetVariantString(output);
	AcceptEntityInput(entity, "AddOutput");
	AcceptEntityInput(entity, "FireUser1");
}
