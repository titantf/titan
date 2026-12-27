// titan-seasonal: Rick May soldier statues (legacy titan/misc/soldierstatue.sp,
// sole owner, and the tribute of titan/event.sp TF2_OnConditionAdded). In the
// Rick May event (not on dodgeball) up to three statues appear every 5–10 min
// at spots from the shared spot finder (titan/spots, #948) for 1 / 5 / 10
// players, with fireworks and an outline visible when you look at them.
// Taunting within 10 m of a statue pays tribute (3 s cooldown): a chat line,
// law `tribute_rick` and base
// 0.1 XP (`xp:tribute`, 100 milli-XP) through titan-economy. `sm_spawnstatues`
// (root) spawns them where you stand.

#define STATUE_MODEL    "models/soldier_statue/soldier_statue.mdl"
#define STATUE_SIZE     1.0
#define STATUE_DISTANCE 10.0      // metres (units / 50)
#define LOOT_DISTANCE   2.5       // outline: aimed within 2.5 m
#define TRIBUTE_COOLDOWN 3.0
#define TRIBUTE_MILLI_XP 100

int g_iStatue[3] = { INVALID_ENT_REFERENCE, ... };
float g_flStatuePos[3][3];        // spots saved every 30-40 s
float g_flStatueSpawned[3][3];    // where the statues stand
float g_flLastTribute[MAXPLAYERS + 1];
int g_iAimedStatue[MAXPLAYERS + 1];
int g_iOutlineOwner[TITAN_ENTITY_SLOTS] = { INVALID_ENT_REFERENCE, ... };

static const char g_sTributeLines[][] =
{
	"paid tribute to Rick May", "paid tribute to Soldier", "paid respects to Rick May", "paid respects to Soldier",
	"paid respects to the fallen Soldier", "is feeling sad", "is sad", "is :(", "loves Soldier",
	"will forever remember the fallen Soldier", ": Thanks, soldier.", ": Godspeed, you magnificent bastard.",
	": You were good son, real good; maybe even the best."
};

void RickMay_Init()
{
	RegAdminCmd("sm_spawnstatues", Command_SpawnStatues, ADMFLAG_CHEATS, "Spawn the soldier statues where you stand");
	CreateTimer(0.2, Timer_StatueAim, _, TIMER_REPEAT);
}

void RickMay_ResetClient(int client)
{
	g_flLastTribute[client] = 0.0;
	g_iAimedStatue[client] = -1;
}

void RickMay_OnMapStart()
{
	PrecacheModel(STATUE_MODEL, true);
	for (int i = 0; i < 3; i++)
	{
		g_iStatue[i] = INVALID_ENT_REFERENCE;
		for (int j = 0; j < 3; j++)
		{
			g_flStatuePos[i][j] = 0.0;
			g_flStatueSpawned[i][j] = 0.0;
		}
	}
	CreateTimer(GetRandomFloat(300.0, 600.0), Timer_SpawnStatues, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	CreateTimer(GetRandomFloat(30.0, 40.0), Timer_SaveStatuePositions, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_SaveStatuePositions(Handle timer)
{
	if (Holiday_Active(Holiday_RickMay))
	{
		Seasonal_SaveSpots(g_flStatuePos, sizeof(g_flStatuePos));
	}
	return Plugin_Continue;
}

public Action Command_SpawnStatues(int client, int args)
{
	if (client == 0)
	{
		Seasonal_Reply(client, "This command can only be run by players.");
		return Plugin_Handled;
	}
	if (!Holiday_Active(Holiday_RickMay) || Seasonal_IsDodgeball())
	{
		Seasonal_Reply(client, "The statues only come in the Rick May holiday (sm_fh 5), and never in Dodgeball.");
		return Plugin_Handled;
	}
	GetClientAbsOrigin(client, g_flStatuePos[0]);
	CreateTimer(0.1, Timer_SpawnStatues, _, TIMER_FLAG_NO_MAPCHANGE);
	LogAction(client, -1, "\"%L\" spawned the soldier statues", client);
	return Plugin_Handled;
}

public Action Timer_SpawnStatues(Handle timer)
{
	RickMay_RemoveStatues();
	if (!Holiday_Active(Holiday_RickMay) || Seasonal_IsDodgeball())
	{
		return Plugin_Continue;
	}
	int players = Seasonal_HumanCount();
	if (players >= 1)
	{
		RickMay_SpawnAt(0);
	}
	if (players >= 5 && GetVectorDistance(g_flStatuePos[0], g_flStatuePos[1]) > 50.0
		&& GetVectorDistance(g_flStatuePos[1], g_flStatuePos[2]) > 50.0)
	{
		RickMay_SpawnAt(1);
	}
	if (players >= 10 && GetVectorDistance(g_flStatuePos[2], g_flStatuePos[0]) > 50.0
		&& GetVectorDistance(g_flStatuePos[2], g_flStatuePos[1]) > 50.0)
	{
		RickMay_SpawnAt(2);
	}
	return Plugin_Continue;
}

void RickMay_SpawnAt(int slot)
{
	if (!Titan_CanSpawnEntity())
	{
		return;
	}
	int statue = CreateEntityByName("entity_soldier_statue");
	if (statue <= MaxClients)
	{
		return;
	}
	char targetName[64];
	Format(targetName, sizeof(targetName), "SpecialSpawn_SoldierStatue%d", statue);
	DispatchKeyValue(statue, "targetname", targetName);
	float angles[3];
	angles[1] = GetRandomFloat(0.0, 360.0);
	DispatchKeyValueVector(statue, "origin", g_flStatuePos[slot]);
	DispatchKeyValueVector(statue, "angles", angles);
	DispatchSpawn(statue);
	SetEntProp(statue, Prop_Data, "m_CollisionGroup", 1);
	SetEntProp(statue, Prop_Data, "m_usSolidFlags", 0x18);
	SetEntProp(statue, Prop_Data, "m_nSolidType", 6);
	SetEntPropFloat(statue, Prop_Send, "m_flModelScale", STATUE_SIZE);

	int outline = CreateEntityByName("tf_taunt_prop");
	if (outline > MaxClients)
	{
		SetEntityModel(outline, STATUE_MODEL);
		SetEntPropFloat(outline, Prop_Send, "m_flModelScale", STATUE_SIZE);
		DispatchKeyValueVector(outline, "origin", g_flStatuePos[slot]);
		DispatchKeyValueVector(outline, "angles", angles);
		SetEntPropEnt(statue, Prop_Data, "m_hEffectEntity", outline);
		SetEntProp(outline, Prop_Send, "m_bGlowEnabled", 1);
		int effects = GetEntProp(outline, Prop_Send, "m_fEffects");
		SetEntProp(outline, Prop_Send, "m_fEffects", effects | (1 << 0) | 16 | 8);
		SetVariantString("!activator");
		AcceptEntityInput(outline, "SetParent", statue);
		g_iOutlineOwner[outline] = EntIndexToEntRef(statue);
		SDKHook(outline, SDKHook_SetTransmit, Hook_StatueOutline);
	}
	Titan_AttachParticle(statue, "utaunt_firework_teamcolor_red", 5.0);
	Titan_AttachParticle(statue, "utaunt_firework_teamcolor_blue", 5.0);
	Titan_AttachParticle(statue, "utaunt_lightning_parent", 5.0);
	g_iStatue[slot] = EntIndexToEntRef(statue);
	GetEntPropVector(statue, Prop_Data, "m_vecAbsOrigin", g_flStatueSpawned[slot]);
}

void RickMay_RemoveStatues()
{
	for (int i = 0; i < 3; i++)
	{
		int statue = EntRefToEntIndex(g_iStatue[i]);
		if (statue > MaxClients && IsValidEntity(statue))
		{
			AcceptEntityInput(statue, "KillHierarchy");
		}
		g_iStatue[i] = INVALID_ENT_REFERENCE;
	}
}

bool RickMay_AnyStatue()
{
	for (int i = 0; i < 3; i++)
	{
		if (EntRefToEntIndex(g_iStatue[i]) > MaxClients)
		{
			return true;
		}
	}
	return false;
}

public bool Trace_IgnoreClient(int entity, int mask, any client)
{
	return entity != client;
}

/** Entity the client aims at within `meters` (legacy GetClientPointVisible), or -1. */
int RickMay_AimedEntity(int client, float meters)
{
	float origin[3], angles[3], end[3];
	GetClientEyePosition(client, origin);
	GetClientEyeAngles(client, angles);
	Handle trace = TR_TraceRayFilterEx(origin, angles, MASK_ALL, RayType_Infinite, Trace_IgnoreClient, client);
	int hit = -1;
	if (TR_DidHit(trace))
	{
		TR_GetEndPosition(end, trace);
		int entity = TR_GetEntityIndex(trace);
		if (entity != client && GetVectorDistance(origin, end) / 50.0 <= meters)
		{
			hit = entity;
		}
	}
	delete trace;
	return hit;
}

/**
 * Aim cache for the outline transmit hook and the "Press [TAUNT]" hint (legacy
 * traced inside SetTransmit for every entity and viewer; now 5 times a second).
 */
public Action Timer_StatueAim(Handle timer)
{
	if (!RickMay_AnyStatue())
	{
		return Plugin_Continue;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		g_iAimedStatue[client] = -1;
		if (!Seasonal_IsHuman(client) || !IsPlayerAlive(client))
		{
			continue;
		}
		int near = RickMay_AimedEntity(client, STATUE_DISTANCE);
		if (near <= MaxClients)
		{
			continue;
		}
		char name[64];
		GetEntPropString(near, Prop_Data, "m_iName", name, sizeof(name));
		if (StrContains(name, "SpecialSpawn_SoldierStatue") == -1)
		{
			continue;
		}
		if (RickMay_AimedEntity(client, LOOT_DISTANCE) == near)
		{
			g_iAimedStatue[client] = near;
		}
		if ((GetClientButtons(client) & IN_SCORE) == 0)
		{
			SetHudTextParams(-1.0, 0.53, 0.3, 255, 255, 255, 255);
			ShowSyncHudText(client, g_hEventHud, "Press [TAUNT] to PAY TRIBUTE");
		}
	}
	return Plugin_Continue;
}

public Action Hook_StatueOutline(int outline, int client)
{
	if (client <= 0 || client > MaxClients || !IsClientInGame(client) || !IsPlayerAlive(client))
	{
		return Plugin_Handled;
	}
	return g_iAimedStatue[client] == EntRefToEntIndex(g_iOutlineOwner[outline]) ? Plugin_Continue : Plugin_Handled;
}

void RickMay_OnTaunt(int client)
{
	if (!Seasonal_IsHuman(client) || !IsPlayerAlive(client) || !Holiday_Active(Holiday_RickMay))
	{
		return;
	}
	float now = GetEngineTime();
	if (now - g_flLastTribute[client] <= TRIBUTE_COOLDOWN)
	{
		return;
	}
	g_flLastTribute[client] = now;
	float pos[3];
	GetClientAbsOrigin(client, pos);
	bool near = false;
	for (int i = 0; i < 3; i++)
	{
		if (EntRefToEntIndex(g_iStatue[i]) > MaxClients && GetVectorDistance(g_flStatueSpawned[i], pos) / 50.0 <= STATUE_DISTANCE)
		{
			near = true;
		}
	}
	if (!near)
	{
		return;
	}
	char name[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, name, sizeof(name), GetClientTeam(client) == view_as<int>(TFTeam_Blue) ? "\x0799CCFF" : "\x07FF4040");
	Titan_PrintNamed(0, "%s %s", name, g_sTributeLines[GetRandomInt(0, sizeof(g_sTributeLines) - 1)]);
	Seasonal_Law(client, LAW_TRIBUTE_RICK);
	Seasonal_AwardXP(client, TRIBUTE_MILLI_XP, "tribute");
}
