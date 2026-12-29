// World helpers of titan-supply (legacy titan/stock/{entity,tf2,particle,player,gamemode,event}.sp,
// titan/function/{particle,gamemessage}.sp, titan/misc/thirdperson.sp), only what
// the supply features use and not already in include/titan/common.

Handle g_hPlaySequence;

void Util_Init()
{
	GameData conf = new GameData("tf2.titan");
	if (conf == null)
	{
		LogError("[titan-supply] gamedata tf2.titan missing: looting animations disabled");
		return;
	}
	StartPrepSDKCall(SDKCall_Player);
	if (PrepSDKCall_SetFromConf(conf, SDKConf_Signature, "CTFPlayer::PlaySpecificSequence"))
	{
		PrepSDKCall_AddParameter(SDKType_String, SDKPass_Pointer);
		g_hPlaySequence = EndPrepSDKCall();
	}
	delete conf;
}

/** Legacy TF2_PlayAnimation (gamedata signature). */
void Util_PlayAnimation(int client, const char[] sequence)
{
	if (g_hPlaySequence != null)
	{
		SDKCall(g_hPlaySequence, client, sequence);
	}
}

void Util_SetThirdPerson(int client, bool enabled)
{
	SetVariantInt(enabled ? 1 : 0);
	AcceptEntityInput(client, "SetForcedTauntCam");
}

/** Legacy StopSoundPerm: stop a sound on every channel. */
void Util_StopSound(int client, const char[] sound)
{
	if (!Titan_IsValidClient(client))
	{
		return;
	}
	StopSound(client, SNDCHAN_AUTO, sound);
	StopSound(client, SNDCHAN_WEAPON, sound);
	StopSound(client, SNDCHAN_VOICE, sound);
	StopSound(client, SNDCHAN_ITEM, sound);
	StopSound(client, SNDCHAN_BODY, sound);
	StopSound(client, SNDCHAN_STREAM, sound);
	StopSound(client, SNDCHAN_VOICE_BASE, sound);
	StopSound(client, SNDCHAN_USER_BASE, sound);
}

/** The `lootSounds` setting (default on): the player hears loot sounds. */
bool Util_HearsLoot(int client)
{
	int value = 1;
	return !g_bApi || !TitanAPI_GetSetting(client, "lootSounds", value) || value != 0;
}

/** A loot sound for one player, unless they turned `lootSounds` off. */
void Util_LootSoundTo(int client, const char[] sound)
{
	if (Util_HearsLoot(client))
	{
		EmitSoundToClient(client, sound);
	}
}

/** EmitSoundToAll of a loot sound: only players with `lootSounds` on hear it. */
void Util_LootSound(const char[] sound, int entity = SOUND_FROM_PLAYER)
{
	int[] clients = new int[MaxClients];
	int total;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientInGame(i) && !IsFakeClient(i) && Util_HearsLoot(i))
		{
			clients[total++] = i;
		}
	}
	if (total > 0)
	{
		EmitSound(clients, total, sound, entity);
	}
}

public bool Trace_DontHitEntity(int entity, int mask, any data)
{
	return entity != data;
}

public bool Trace_WorldOnly(int entity, int mask, any data)
{
	return entity == 0;
}

public bool Trace_HitOnlyEntities(int entity, int mask, any data)
{
	return entity > MaxClients;
}

// Aim traces are cached per client and game tick: the outline SetTransmit hooks
// ask for every outline entity and every client on every frame.
int g_iAimTick[MAXPLAYERS + 1][2];
int g_iAimHit[MAXPLAYERS + 1][2];
float g_flAimDistance[MAXPLAYERS + 1][2];

/** Legacy GetClientPointVisible: entity under the crosshair within `distance` (× 50 units), or -1. */
int Util_GetAimTarget(int client, float distance)
{
	int slot = distance > LOOTING_DISTANCE ? 1 : 0;
	int tick = GetGameTickCount();
	if (g_iAimTick[client][slot] == tick && g_flAimDistance[client][slot] == distance)
	{
		return g_iAimHit[client][slot];
	}
	float origin[3], angles[3], end[3];
	GetClientEyePosition(client, origin);
	GetClientEyeAngles(client, angles);
	Handle trace = TR_TraceRayFilterEx(origin, angles, MASK_ALL, RayType_Infinite, Trace_DontHitEntity, client);
	TR_GetEndPosition(end, trace);
	int hit = Supply_ShotTarget(TR_GetEntityIndex(trace)); // a shot box stands for its visible prop
	bool ok = TR_DidHit(trace) && hit != client && GetVectorDistance(origin, end) / 50.0 <= distance;
	delete trace;
	g_iAimTick[client][slot] = tick;
	g_flAimDistance[client][slot] = distance;
	g_iAimHit[client][slot] = ok ? hit : -1;
	return g_iAimHit[client][slot];
}

/** Legacy IsPlayerStuckInEnt. */
bool Util_IsStuck(int client)
{
	float mins[3], maxs[3], origin[3];
	GetClientMins(client, mins);
	GetClientMaxs(client, maxs);
	GetClientAbsOrigin(client, origin);
	TR_TraceHullFilter(origin, origin, mins, maxs, MASK_PLAYERSOLID, Trace_HitOnlyEntities);
	int entity = TR_GetEntityIndex();
	return entity > 0 && IsValidEdict(entity) && GetEntProp(entity, Prop_Data, "m_CollisionGroup", 4) != 2;
}

/** Solid for a player at a new place: the world too, but no other player and nothing that players walk through. */
public bool Trace_BlocksPlace(int entity, int mask, any data)
{
	return entity == 0 || (entity > MaxClients && GetEntProp(entity, Prop_Data, "m_CollisionGroup", 4) != 2);
}

/** The world and the walls and doors that a map adds to it. */
public bool Trace_WallsOnly(int entity, int mask, any data)
{
	char classname[8];
	return entity == 0
		|| (entity > MaxClients && GetEntityClassname(entity, classname, sizeof(classname)) && strncmp(classname, "func_", 5) == 0);
}

/** Move a player to the nearest free place that no wall is in front of (#4796). False = there is none. */
static bool Util_Unstick(int client)
{
	float mins[3], maxs[3], origin[3], middle[3], place[3], target[3], move[3];
	GetClientMins(client, mins);
	GetClientMaxs(client, maxs);
	GetClientAbsOrigin(client, origin);
	middle = origin;
	middle[2] += maxs[2] * 0.5;
	for (int i = 0; i < UNSTICK_TRIES; i++)
	{
		Unstick_Move(i, move);
		AddVectors(origin, move, place);
		TR_TraceHullFilter(place, place, mins, maxs, MASK_PLAYERSOLID, Trace_BlocksPlace);
		if (TR_DidHit())
		{
			continue;
		}
		AddVectors(middle, move, target);
		TR_TraceRayFilter(middle, target, MASK_PLAYERSOLID, RayType_EndPoint, Trace_WallsOnly);
		if (!TR_DidHit())
		{
			TeleportEntity(client, place, NULL_VECTOR, NULL_VECTOR);
			return true;
		}
	}
	return false;
}

/** Push alive players out of a fresh supply spawn (legacy loop in the landing hooks). */
void Util_UnstickPlayers(const char[] what)
{
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!Titan_IsValidClient(i) || !IsPlayerAlive(i) || !Util_IsStuck(i))
		{
			continue;
		}
		bool moved = Util_Unstick(i);
		if (IsFakeClient(i))
		{
			continue;
		}
		if (moved)
		{
			PrintToChat(i, "\x07FF4040You were pushed away due to a %s spawn.", what);
		}
		else
		{
			PrintToChat(i, "\x07FF4040A %s spawned on you and there is no room beside it. Can't move? Open the console and type: kill", what);
		}
	}
}

/** Legacy CreatePushAway: a point_push for `seconds`. */
void Util_CreatePushAway(const float pos[3], float seconds)
{
	if (!Titan_CanSpawnEntity())
	{
		return;
	}
	int entity = CreateEntityByName("point_push");
	if (!Titan_IsValidServerEnt(entity))
	{
		return;
	}
	DispatchKeyValue(entity, "enabled", "1");
	DispatchKeyValue(entity, "magnitude", "1000.0");
	DispatchKeyValue(entity, "radius", "270.0");
	DispatchKeyValue(entity, "inner_radius", "200.0");
	DispatchKeyValue(entity, "spawnflags", "8");
	DispatchSpawn(entity);
	ActivateEntity(entity);
	AcceptEntityInput(entity, "TurnOn");
	AcceptEntityInput(entity, "Enable");
	TeleportEntity(entity, pos, NULL_VECTOR, NULL_VECTOR);
	Titan_KillEntityIn(entity, seconds);
}

/** Legacy ShowParticle: a particle system at `pos`, killed after `seconds`. */
void Util_ShowParticle(const float pos[3], const char[] effect, float seconds)
{
	if (!Titan_CanSpawnEntity())
	{
		return;
	}
	int particle = CreateEntityByName("info_particle_system");
	if (!Titan_IsValidEnt(particle))
	{
		return;
	}
	DispatchKeyValueVector(particle, "origin", pos);
	DispatchKeyValue(particle, "effect_name", effect);
	DispatchSpawn(particle);
	ActivateEntity(particle);
	AcceptEntityInput(particle, "start");
	Titan_KillEntityIn(particle, seconds);
}

/** Legacy `sm_servertype` cvar (Idle/Sandbox = farm, Dodgeball). */
bool Util_ServerTypeContains(const char[] needle)
{
	if (g_cvServerType == null)
	{
		g_cvServerType = FindConVar("sm_servertype");
	}
	if (g_cvServerType == null)
	{
		return false;
	}
	char type[64];
	g_cvServerType.GetString(type, sizeof(type));
	return StrContains(type, needle, false) != -1;
}

/** Idle / sandbox servers: play pays nothing (include/titan/nopay.inc, #1728). */
bool Util_IsFarmMode()
{
	return TitanNoPay_Is();
}

bool Util_IsDodgeball()
{
	return Util_ServerTypeContains("Dodgeball");
}

/** Legacy g_bIsRoundActive (normal modes: round running or sudden death). */
bool Util_IsRoundActive()
{
	RoundState state = GameRules_GetRoundState();
	return state == RoundState_RoundRunning || state == RoundState_Stalemate;
}

/**
 * Loot may lie on the floor and be taken: a running round, and in MvM also the break between two
 * waves, where a supply drop of the wave before can still be shot.
 */
bool Util_IsLootTime()
{
	return Util_IsRoundActive()
		|| (GameRules_GetRoundState() == RoundState_BetweenRounds && GameRules_GetProp("m_bPlayingMannVsMachine") != 0);
}

/** Season of a forced `titan_force_holiday` value (legacy TitanEvent, see titan-seasonal/pure.sp). */
static int Util_HolidayForced(int forced)
{
	switch (forced)
	{
		case 3, 4:
		{
			return HOLIDAY_APRILFOOLS;
		}
		case 6:
		{
			return HOLIDAY_BIRTHDAY;
		}
		case 7, 8:
		{
			return HOLIDAY_HALLOWEEN;
		}
		case 9, 10, 11:
		{
			return HOLIDAY_CHRISTMAS;
		}
	}
	return HOLIDAY_NONE; // lunar, Valentine's and Rick May have no supply models
}

/** True when the server bootstrap has the season calendar; `on` is whether `key` is active. */
static bool Util_HolidayServer(const char[] key, bool &on)
{
	char path[64];
	Format(path, sizeof(path), "seasonal.active.%s", key);
	int value = 0;
	if (!g_bApi || !TitanAPI_GetServerInt(path, value))
	{
		return false;
	}
	on = value != 0;
	return true;
}

/**
 * Season of the supply models, from the shared season calendar (#1042): a
 * forced `titan_force_holiday` (titan-seasonal, sm_fh), else the server's
 * bootstrap `seasonal.active.*`, else the same UTC dates the calendar uses
 * (packages/game-contract seasonal.ts) while the bootstrap is not loaded.
 */
int Util_Holiday()
{
	ConVar force = FindConVar("titan_force_holiday");
	if (force != null && force.IntValue >= 1)
	{
		return Util_HolidayForced(force.IntValue);
	}
	bool on;
	if (Util_HolidayServer("christmas", on))
	{
		if (on)
		{
			return HOLIDAY_CHRISTMAS;
		}
		if (Util_HolidayServer("halloween", on) && on)
		{
			return HOLIDAY_HALLOWEEN;
		}
		if (Util_HolidayServer("aprilFools", on) && on)
		{
			return HOLIDAY_APRILFOOLS;
		}
		if (Util_HolidayServer("birthday", on) && on)
		{
			return HOLIDAY_BIRTHDAY;
		}
		return HOLIDAY_NONE;
	}
	int year, month, day, hour, minute, weekday;
	Titan_UtcParts(GetTime(), year, month, day, hour, minute, weekday);
	if ((month == 11 && day >= 25) || month == 12 || (month == 1 && day <= 5))
	{
		return HOLIDAY_CHRISTMAS;
	}
	if (month == 10 || (month == 11 && day <= 7))
	{
		return HOLIDAY_HALLOWEEN;
	}
	if (month == 4 && day <= 8)
	{
		return HOLIDAY_APRILFOOLS;
	}
	if (month == 8)
	{
		return HOLIDAY_BIRTHDAY;
	}
	return HOLIDAY_NONE;
}

void Util_HolidayName(int holiday, char[] out, int maxlen)
{
	static const char names[HOLIDAY_COUNT][] = { "none", "aprilFools", "birthday", "halloween", "christmas" };
	strcopy(out, maxlen, names[holiday >= 0 && holiday < HOLIDAY_COUNT ? holiday : HOLIDAY_NONE]);
}

/** Health multiplier of the x10/x100/x1000 modes (legacy tf2x*_enabled cvars, spawn values). */
int Util_HealthScale()
{
	ConVar cv = FindConVar("tf2x10_enabled");
	if (cv != null && cv.IntValue == 1)
	{
		return 2;
	}
	cv = FindConVar("tf2x100_enabled");
	if (cv != null && cv.IntValue == 1)
	{
		return 3;
	}
	cv = FindConVar("tf2x1000_enabled");
	if (cv != null && cv.IntValue == 1)
	{
		return 4;
	}
	return 1;
}

/** Announcement "<name> has <method>: <colored text>" to everyone. */
void Util_AnnounceAll(int client, const char[] method, const char[] color, const char[] text)
{
	char name[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, name, sizeof(name));
	Titan_PrintNamed(0, "%s has %s: \x07%s%s", name, method, color, text);
}

/** Legacy ShowGameMessage: a game_text_tf message for everyone. */
void Util_GameMessage(const char[] message, const char[] icon, float seconds)
{
	int entity = CreateEntityByName("game_text_tf");
	if (!Titan_IsValidServerEnt(entity))
	{
		return;
	}
	DispatchKeyValue(entity, "message", message);
	DispatchKeyValue(entity, "display_to_team", "0");
	DispatchKeyValue(entity, "icon", icon);
	DispatchKeyValue(entity, "targetname", "titan_supply_message");
	DispatchKeyValue(entity, "background", "0");
	DispatchSpawn(entity);
	AcceptEntityInput(entity, "Display", entity, entity);
	Titan_KillEntityIn(entity, seconds);
}
