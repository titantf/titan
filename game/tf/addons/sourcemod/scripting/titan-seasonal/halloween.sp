// titan-seasonal: automated holiday hooks (legacy titan/event/event.sp,
// titan/event/halloween/function.sp and the holiday parts of titan/event.sp
// OnEntityCreated):
// - spawn: April Fools phase 1 gives everyone the Binoculus; Halloween in MvM
//   gives robots Halloween hats (1 in 5 a skeleton model) and every player
//   the Halloween spells (voice, pumpkin bombs, green flames, death ghosts);
//   Christmas in MvM gives the robots a festive hat;
// - death of a robot with a skeleton model: law `kill_skeleton` for the player
//   who destroyed it (#3298);
// - death: in Halloween a killed player may raise a skeleton (1 in 8, bots
//   1 in 80) and drop a crumpkin (1 in 3, bots 1 in 30): crit candy on pickup,
//   law `pickup_crumpkin`;
// - round start: the spell HUD and, where spells are given, a tip once per
//   visit of a player; MvM switches to the 666 popfile
//   type (Halloween bomb / tank skins);
// - outside Halloween the Halloween health kit model and soul packs are removed,
//   except on Ghost Town, whose challenge set counts souls all year (#363). The MvM servers' sigsegv
//   extension can stop the soul packs of MvM before they exist: Halloween_ApplySouls sets it (#4917).

#define HALLOWEEN_HORDE_MAX_LIFE 60.0
#define CRUMPKIN_MODEL "models/props_halloween/pumpkin_loot.mdl"

/** This map keeps its soul packs outside Halloween (set on each map start). */
static bool g_bHalloweenKeepSouls;
static int s_iSpellTipTold[MAXPLAYERS + 1];
/** This robot wears a skeleton model in this life. */
static bool s_bSkeletonRobot[MAXPLAYERS + 1];

static const int g_iHalloweenBotHats[] =
{
	581, 278, 941, 287, 576, 578, 579, 580,   // Monoculus, HHH head, skull island topper, spine-chilling skulls
	30996,                                    // Terror-antula (2018)
	31058, 31060, 31062, 31063,               // Scream Fortress 2019
	31129, 31152, 31134, 31135, 31128, 31136, 31131, 31132  // Scream Fortress 2020
};

void Halloween_Init()
{
	HookEvent("player_spawn", Event_HolidaySpawn);
	HookEvent("player_death", Event_HolidayDeath, EventHookMode_Pre);
	HookEvent("mvm_begin_wave", Event_HolidayRoundStart);
	HookEvent("teamplay_round_start", Event_HolidayRoundStart);
}

void Halloween_OnMapStart()
{
	g_bHalloweenKeepSouls = Seasonal_MapContains("mvm_ghost_town");
	PrecacheModel(CRUMPKIN_MODEL, true);
	PrecacheModel("models/bots/skeleton_sniper/skeleton_sniper.mdl", true);
	PrecacheModel("models/bots/skeleton_sniper_boss/skeleton_sniper_boss.mdl", true);
	PrecacheSound("items/pumpkin_pickup.wav", true);
	PrecacheSound("items/pumpkin_drop.wav", true);
}

/**
 * The config that ships with the sigsegv extension of the MvM servers turns off every soul pack in MvM.
 * Off where souls count (Halloween, Ghost Town), on elsewhere: no pack is made only to be removed. The
 * setting stays through a map change, so each map sets it. Other servers do not have it.
 */
void Halloween_ApplySouls()
{
	ConVar noSouls = FindConVar("sig_mvm_no_halloween_souls");
	if (noSouls != null)
	{
		noSouls.BoolValue = !g_bHalloweenKeepSouls && !Holiday_Active(Holiday_Halloween);
	}
}

public void Event_HolidaySpawn(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	s_bSkeletonRobot[client] = false;
	if (client <= 0 || !IsClientInGame(client) || GetEntProp(client, Prop_Send, "m_bInUpgradeZone") != 0)
	{
		return;
	}
	if (Holiday_Active(Holiday_AprilFoolsPhase1) && IsPlayerAlive(client))
	{
		Seasonal_CreateHat(client, 31060, 9, 401);
	}
	if (Holiday_Active(Holiday_Halloween) && Seasonal_IsMvM())
	{
		if (!Seasonal_IsAOT() || Seasonal_MapContains("cp_mercenarypark"))
		{
			if (IsFakeClient(client) && IsPlayerAlive(client))
			{
				Seasonal_StripHats(client);
				if (GetRandomInt(1, 5) == 1)
				{
					char model[PLATFORM_MAX_PATH];
					GetEntPropString(client, Prop_Data, "m_ModelName", model, sizeof(model));
					CreateTimer(0.1, StrContains(model, "boss") != -1 ? Timer_HalloweenBossBotModel : Timer_HalloweenBotModel,
						GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
				}
				Seasonal_CreateHat(client, g_iHalloweenBotHats[GetRandomInt(0, sizeof(g_iHalloweenBotHats) - 1)], 13, 666);
			}
		}
		if (g_bAttrib)
		{
			TF2Attrib_SetByName(client, "SPELL: Halloween voice modulation", 1.0);
			TF2Attrib_SetByName(client, "SPELL: Halloween pumpkin explosions", 1.0);
			TF2Attrib_SetByName(client, "SPELL: Halloween green flames", 1.0);
			TF2Attrib_SetByName(client, "SPELL: Halloween death ghosts", 1.0);
		}
	}
	if (Holiday_Active(Holiday_Christmas) && Seasonal_IsMvM() && GetClientTeam(client) != Titan_HumanTeam()
		&& IsFakeClient(client) && IsPlayerAlive(client))
	{
		Seasonal_StripHats(client);
		Seasonal_CreateHat(client, 666, 14, 25);
	}
}

void Halloween_SkeletonModel(int userid, const char[] model)
{
	int client = GetClientOfUserId(userid);
	if (client <= 0 || !IsPlayerAlive(client))
	{
		return;
	}
	char name[MAX_NAME_LENGTH];
	GetClientName(client, name, sizeof(name));
	if (StrContains(name, "Sentry Buster") != -1)
	{
		return;
	}
	SetVariantString(model);
	AcceptEntityInput(client, "SetCustomModel");
	SetEntProp(client, Prop_Send, "m_bUseClassAnimations", 1);
	s_bSkeletonRobot[client] = true;
}

public Action Timer_HalloweenBotModel(Handle timer, int userid)
{
	Halloween_SkeletonModel(userid, "models/bots/skeleton_sniper/skeleton_sniper.mdl");
	return Plugin_Stop;
}

public Action Timer_HalloweenBossBotModel(Handle timer, int userid)
{
	Halloween_SkeletonModel(userid, "models/bots/skeleton_sniper_boss/skeleton_sniper_boss.mdl");
	return Plugin_Stop;
}

public Action Event_HolidayDeath(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	int attacker = GetClientOfUserId(event.GetInt("attacker"));
	if (client <= 0 || !IsClientInGame(client) || client == attacker)
	{
		return Plugin_Continue;
	}
	if (!Holiday_Active(Holiday_Halloween) || Seasonal_IsFarmMode() || Seasonal_NoSpawnMode())
	{
		return Plugin_Continue;
	}
	if (event.GetInt("death_flags") & 32)   // dead ringer feign death
	{
		return Plugin_Continue;
	}
	bool bot = IsFakeClient(client);
	if (bot && s_bSkeletonRobot[client])
	{
		s_bSkeletonRobot[client] = false;
		Seasonal_Law(attacker, LAW_KILL_SKELETON);
	}
	if (GetRandomInt(1, bot ? 80 : 8) == 1)
	{
		Halloween_SpawnSkeleton(client);
	}
	if (GetRandomInt(1, bot ? 30 : 3) == 1)
	{
		float pos[3];
		GetClientAbsOrigin(client, pos);
		Halloween_SpawnCrumpkins(pos, 1);
	}
	return Plugin_Continue;
}

public void Event_HolidayRoundStart(Event event, const char[] name, bool dontBroadcast)
{
	if (!Holiday_Active(Holiday_Halloween))
	{
		return;
	}
	Halloween_EnableSpellHud();
	bool spells = Spells_MapAllowed() && !Seasonal_NoSpawnMode();
	for (int client = 1; spells && client <= MaxClients; client++)
	{
		if (Seasonal_TellOnce(client, s_iSpellTipTold))
		{
			PrintToChat(client, "%sHalloween season is active. Equip your spellbook to get a random spell every 20 seconds during the event.", TIP_TAG);
		}
	}
	if (Seasonal_IsMvM())
	{
		Halloween_Force666();
	}
}

/** Legacy Map_EnableSpellHUD: a tf_logic_holiday with spells enabled. */
void Halloween_EnableSpellHud()
{
	int entity = FindEntityByClassname(-1, "tf_logic_holiday");
	if (entity == -1)
	{
		entity = CreateEntityByName("tf_logic_holiday");
		if (entity == -1)
		{
			return;
		}
		DispatchKeyValue(entity, "holiday_type", "2");
		DispatchSpawn(entity);
	}
	SetVariantInt(1);
	AcceptEntityInput(entity, "HalloweenSetUsingSpells");
}

/** Legacy MvM_Force666: Halloween popfile type (refreshes the objective resource first). */
void Halloween_Force666()
{
	int manager = FindEntityByClassname(-1, "info_populator");
	if (manager != -1 && g_hSDKUpdateObjectiveResource != null)
	{
		SDKCall(g_hSDKUpdateObjectiveResource, manager);
	}
	int resource = FindEntityByClassname(-1, "tf_objective_resource");
	if (resource != -1)
	{
		SetEntProp(resource, Prop_Send, "m_nMvMEventPopfileType", 1);
	}
}

void Halloween_SpawnSkeleton(int client)
{
	if (!Titan_CanSpawnEntity())
	{
		return;
	}
	int skeleton = CreateEntityByName("tf_zombie");
	if (skeleton <= MaxClients)
	{
		return;
	}
	float origin[3], angles[3];
	GetClientAbsOrigin(client, origin);
	angles[1] = GetRandomFloat(1.0, 360.0);
	TeleportEntity(skeleton, origin, angles, NULL_VECTOR);
	DispatchSpawn(skeleton);
	int team = GetClientTeam(client);
	SetEntProp(skeleton, Prop_Send, "m_iTeamNum", team);
	SetEntProp(skeleton, Prop_Send, "m_nSkin", team >= 2 ? team - 2 : 0);
	Titan_KillEntityIn(skeleton, HALLOWEEN_HORDE_MAX_LIFE);
}

/** Legacy SpawnCrumpkins (titan/loot/crumpkin.sp): crit candy pickups thrown around `pos`. */
void Halloween_SpawnCrumpkins(const float pos[3], int count)
{
	RoundState state = GameRules_GetRoundState();
	if (state != RoundState_RoundRunning && state != RoundState_Stalemate)
	{
		return;
	}
	float velocity[3];
	char targetName[32];
	for (int i = 0; i < count; i++)
	{
		if (!Titan_CanSpawnEntity())
		{
			return;
		}
		int entity = CreateEntityByName("tf_halloween_pickup");
		if (entity <= MaxClients)
		{
			continue;
		}
		Format(targetName, sizeof(targetName), "%.0f_S", GetEngineTime());
		DispatchKeyValue(entity, "modelscale", "1.1");
		DispatchKeyValue(entity, "targetname", targetName);
		DispatchKeyValue(entity, "powerup_model", CRUMPKIN_MODEL);
		DispatchKeyValue(entity, "pickup_sound", "items/pumpkin_pickup.wav");
		TeleportEntity(entity, pos, NULL_VECTOR, NULL_VECTOR);
		DispatchSpawn(entity);
		// EFL_KILLME (1 << 0): the crumpkin fell out of the level inside DispatchSpawn and
		// is already queued for deletion. Overwriting m_iEFlags would clear that mark,
		// and a second remove makes the engine delete it twice and crash (#1147).
		if (GetEntProp(entity, Prop_Data, "m_iEFlags") & (1 << 0))
		{
			continue;
		}
		ActivateEntity(entity);
		SetEntityMoveType(entity, MOVETYPE_FLYGRAVITY);
		SetEntProp(entity, Prop_Data, "m_iEFlags", (1 << 23) | (1 << 22) | (2 << 18));
		velocity[0] = GetRandomFloat(-300.0, 300.0);
		velocity[1] = GetRandomFloat(-300.0, 300.0);
		velocity[2] = GetRandomFloat(300.0, 500.0);
		TeleportEntity(entity, NULL_VECTOR, NULL_VECTOR, velocity);
		SetEntProp(entity, Prop_Data, "m_MoveCollide", 1);
		SDKHook(entity, SDKHook_Touch, Hook_CrumpkinTouch);
		SetVariantString("OnRedPickup !self:Kill::0.0:1");
		AcceptEntityInput(entity, "AddOutput");
		SetVariantString("OnBluePickup !self:Kill::0.0:1");
		AcceptEntityInput(entity, "AddOutput");
		Titan_KillEntityIn(entity, 30.0);
		EmitSoundToAll("items/pumpkin_drop.wav", entity);
	}
}

public Action Hook_CrumpkinTouch(int entity, int client)
{
	if (client <= 0 || client > MaxClients || !IsClientInGame(client) || !IsPlayerAlive(client)
		|| TF2_IsPlayerInCondition(client, TFCond_Cloaked))
	{
		return Plugin_Handled;
	}
	char targetName[32], parts[2][16];
	GetEntPropString(entity, Prop_Data, "m_iName", targetName, sizeof(targetName));
	ExplodeString(targetName, "_", parts, sizeof(parts), sizeof(parts[]));
	if (GetEngineTime() - StringToFloat(parts[0]) < 1.3)
	{
		return Plugin_Handled;
	}
	SDKUnhook(entity, SDKHook_Touch, Hook_CrumpkinTouch);
	TF2_AddCondition(client, TFCond_HalloweenCritCandy, 3.2);
	Seasonal_Law(client, LAW_PICKUP_CRUMPKIN);
	return Plugin_Continue;
}

/** Outside Halloween: plain health kits, no soul packs but on Ghost Town (legacy Hook_HealthPackSpawned / Hook_OnSoulSpawned). */
void Halloween_OnEntityCreated(int entity, const char[] classname)
{
	if (entity <= MaxClients || Holiday_Active(Holiday_Halloween))
	{
		return;
	}
	if (StrContains(classname, "item_healthkit_") != -1)
	{
		SDKHook(entity, SDKHook_SpawnPost, Hook_HealthPackSpawned);
	}
	else if (!g_bHalloweenKeepSouls && StrEqual(classname, "halloween_souls_pack", false))
	{
		SDKHook(entity, SDKHook_Spawn, Hook_SoulSpawned);
	}
}

public void Hook_HealthPackSpawned(int entity)
{
	SDKUnhook(entity, SDKHook_SpawnPost, Hook_HealthPackSpawned);
	SetEntProp(entity, Prop_Send, "m_nModelIndexOverrides", 0, _, 2);
}

public Action Hook_SoulSpawned(int entity)
{
	SDKUnhook(entity, SDKHook_Spawn, Hook_SoulSpawned);
	RemoveEntity(entity);
	return Plugin_Handled;
}
