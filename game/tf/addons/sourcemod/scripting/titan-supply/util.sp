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
	int hit = TR_GetEntityIndex(trace);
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

/** Push alive players out of a fresh supply spawn (legacy loop in the landing hooks). */
void Util_UnstickPlayers(const char[] what)
{
	float pos[3], ang[3];
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!Titan_IsValidClient(i) || !IsPlayerAlive(i))
		{
			continue;
		}
		int tries = 0;
		while (Util_IsStuck(i) && tries < 10)
		{
			GetClientAbsOrigin(i, pos);
			GetClientEyeAngles(i, ang);
			pos[1] += 10.0;
			TeleportEntity(i, pos, ang, NULL_VECTOR);
			tries++;
		}
		if (tries > 0 && !IsFakeClient(i))
		{
			PrintToChat(i, "\x07FF4040You were pushed away due to a %s spawn. Please type /stuck if you are stuck in a wall or object.", what);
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
	if (!Titan_IsValidEnt(entity))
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

/** Glow outline (tf_taunt_prop) visible only to players aiming at `owner`. */
int Util_CreateOutline(int owner, const char[] model, const char[] scale, const float pos[3], const float ang[3], SDKHookCB transmit, int skin = -1)
{
	int outline = CreateEntityByName("tf_taunt_prop");
	if (!Titan_IsValidEnt(outline))
	{
		return -1;
	}
	SetEntityModel(outline, model);
	if (scale[0] != '\0')
	{
		DispatchKeyValue(outline, "modelscale", scale);
	}
	DispatchKeyValueVector(outline, "origin", pos);
	DispatchKeyValueVector(outline, "angles", ang);
	SetEntPropEnt(owner, Prop_Data, "m_hEffectEntity", outline);
	SetEntProp(outline, Prop_Send, "m_bGlowEnabled", 1);
	if (skin >= 0)
	{
		SetEntProp(outline, Prop_Send, "m_nSkin", skin);
	}
	int effects = GetEntProp(outline, Prop_Send, "m_fEffects");
	SetEntProp(outline, Prop_Send, "m_fEffects", effects | (1 << 0) | 16 | 8);
	Titan_SetParent(owner, outline);
	g_iOutline[outline] = EntIndexToEntRef(owner);
	SDKHook(outline, SDKHook_SetTransmit, transmit);
	return outline;
}

/** Outline visible only when the player looks at its owner (loot distance). */
public Action Hook_OutlineTransmit(int outline, int client)
{
	if (!Titan_IsValidClient(client) || !IsPlayerAlive(client))
	{
		return Plugin_Handled;
	}
	return Util_GetAimTarget(client, LOOTING_DISTANCE) == EntRefToEntIndex(g_iOutline[outline]) ? Plugin_Continue : Plugin_Handled;
}

/** Legacy GetRandomAliveNonAFKPlayer: alive, on the ground, not AFK, not in spawn (unless allowed). */
int Util_RandomActivePlayer(bool allowInSpawn)
{
	int candidates[MAXPLAYERS + 1];
	int count = 0;
	bool mvm = Titan_IsMvM();
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!Titan_IsValidClient(i) || !IsPlayerAlive(i) || !(GetEntityFlags(i) & FL_ONGROUND))
		{
			continue;
		}
		if (!IsFakeClient(i) && g_bIdle && IdleSys_IsClientIdle(i))
		{
			continue;
		}
		if ((mvm && IsFakeClient(i)) || (!allowInSpawn && g_bInSpawn[i]))
		{
			continue;
		}
		candidates[count++] = i;
	}
	return count == 0 ? -1 : candidates[GetRandomInt(0, count - 1)];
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

bool Util_IsFarmMode()
{
	return Util_ServerTypeContains("Idle") || Util_ServerTypeContains("Sandbox");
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

/** Holiday theme by date (legacy g_bIsEventActive) or forced by titan_supply_force_holiday. */
int Util_Holiday()
{
	int forced = g_cvForceHoliday.IntValue;
	if (forced > 0)
	{
		return forced - 1;
	}
	char buffer[4];
	FormatTime(buffer, sizeof(buffer), "%m");
	int month = StringToInt(buffer);
	FormatTime(buffer, sizeof(buffer), "%d");
	int day = StringToInt(buffer);
	if (month == 4 && day <= 8)
	{
		return HOLIDAY_APRILFOOLS;
	}
	if (month == 8)
	{
		return HOLIDAY_BIRTHDAY;
	}
	if (month == 10 || (month == 11 && day <= 7))
	{
		return HOLIDAY_HALLOWEEN;
	}
	if ((month == 11 && day >= 25) || month == 12 || (month == 1 && day <= 5))
	{
		return HOLIDAY_CHRISTMAS;
	}
	return HOLIDAY_NONE;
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
	PrintToChatAll("\x0799CCFF%N \x07FFFFFFhas %s: \x07%s%s", client, method, color, text);
}

/** Legacy ShowGameMessage: a game_text_tf message for everyone. */
void Util_GameMessage(const char[] message, const char[] icon, float seconds)
{
	int entity = CreateEntityByName("game_text_tf");
	if (!Titan_IsValidEnt(entity))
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
