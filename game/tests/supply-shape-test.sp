// Puts every supply prop of titan-supply on a real server, for game/tests/supply-shape.sh (titantf/titan#925). Never on
// a live server. This is the whole plugin; the commands only call it and write down what the engine then has.
//
//   shape_prop <drop|chest|vault|faucet|bag|box> <season or tier>   one prop; when it has landed, its boxes and where players
//                                                           and level shots stop go to data/supply-shape.txt
//   shape_gem <season>     one gem and the area that takes it
//   shape_blast            30 explosions around the prop: each hurts it once
//   shape_walk             the bot walks into the prop
//   shape_fire <slot>      the bot attacks the prop with that weapon for 3 seconds
//   shape_break            the prop is destroyed: loot, and nothing of it stays
//   shape_clear            every supply prop goes, without loot
#pragma semicolon 1
#pragma newdecls required

#define OnPluginStart Supply_OnPluginStart
#define OnPlayerRunCmd Supply_OnPlayerRunCmd
#include "titan-supply.sp"
#undef OnPlayerRunCmd
#undef OnPluginStart

#define DUMP "addons/sourcemod/data/supply-shape.txt"
#define BLASTS 30
#define BLAST_DAMAGE 80

char g_sName[48];
float g_flSpot[3];
int g_iProp = INVALID_ENT_REFERENCE;
int g_iBoxes[SUPPLY_PARTS];
int g_iBoxCount;
int g_iBlast;
int g_iBlastBad;
int g_iHurt;
int g_iHurtMost;
float g_flFireUntil;
float g_flWalkUntil;
float g_flWalkYaw;
float g_flWalkLast[3];
float g_flWalkJitter;
float g_flAiMove[3];
int g_iAiButtons;

#include "supply-shape-measure.sp"

public void OnPluginStart()
{
	CreateConVar("titan_force_holiday", "1", "The season, as titan-seasonal has it");
	Supply_OnPluginStart();
	RegServerCmd("shape_prop", Shape_Prop);
	RegServerCmd("shape_gem", Shape_Gem);
	RegServerCmd("shape_blast", Shape_Blast);
	RegServerCmd("shape_walk", Shape_Walk);
	RegServerCmd("shape_fire", Shape_Fire);
	RegServerCmd("shape_break", Shape_Break);
	RegServerCmd("shape_clear", Shape_Clear);
	HookEvent("npc_hurt", Shape_OnHurt);
	LogMessage("Shape test: ready");
}

/** Open ground, as wide as there is, near the health and ammo of the map. */
bool Shape_Spot(float spot[3])
{
	static const char marks[][] = { "item_healthkit_small", "item_healthkit_medium", "item_ammopack_medium", "item_ammopack_small", "team_control_point" };
	for (float half = 260.0; half >= 80.0; half -= 60.0)
	{
		float mins[3], maxs[3], from[3], to[3];
		mins[0] = mins[1] = -half;
		maxs[0] = maxs[1] = half;
		maxs[2] = 420.0;
		for (int m = 0; m < sizeof(marks); m++)
		{
			int entity = -1;
			while ((entity = FindEntityByClassname(entity, marks[m])) != -1)
			{
				for (int i = 0; i < 49; i++)
				{
					GetEntPropVector(entity, Prop_Data, "m_vecAbsOrigin", from);
					from[0] += float(i % 7 - 3) * 160.0;
					from[1] += float(i / 7 - 3) * 160.0;
					from[2] += 200.0;
					to = from;
					to[2] -= 600.0;
					TR_TraceRayFilter(from, to, MASK_PLAYERSOLID, RayType_EndPoint, Trace_WorldOnly);
					if (TR_StartSolid() || !TR_DidHit())
					{
						continue;
					}
					TR_GetEndPosition(spot);
					from = spot;
					from[2] += 24.0;
					TR_TraceHullFilter(from, from, mins, maxs, MASK_PLAYERSOLID, Trace_WorldOnly);
					if (!TR_DidHit() && !TR_PointOutsideWorld(from))
					{
						LogMessage("Shape test: spot %.0f %.0f %.0f, %.0f units free each way", spot[0], spot[1], spot[2], half);
						return true;
					}
				}
			}
		}
	}
	return false;
}

void Shape_Season(const char[] season)
{
	static const char names[][] = { "none", "aprilfools", "birthday", "halloween", "christmas" };
	static const int forced[] = { 1, 3, 6, 7, 9 };
	for (int i = 0; i < sizeof(names); i++)
	{
		if (StrEqual(season, names[i]))
		{
			FindConVar("titan_force_holiday").IntValue = forced[i];
			if (Util_Holiday() != i)
			{
				LogError("Shape test: season %s is %d", season, Util_Holiday());
			}
			return;
		}
	}
	LogError("Shape test: no season %s", season);
}

public Action Shape_Prop(int args)
{
	char kind[16], which[16];
	GetCmdArg(1, kind, sizeof(kind));
	GetCmdArg(2, which, sizeof(which));
	if (g_flSpot[0] == 0.0 && g_flSpot[1] == 0.0 && !Shape_Spot(g_flSpot))
	{
		LogError("Shape test: no open ground");
		return Plugin_Handled;
	}
	Shape_Clear(0);
	Format(g_sName, sizeof(g_sName), "%s-%s", kind, which);
	Shape_Season(StrEqual(kind, "drop") || StrEqual(kind, "chest") ? which : "none");
	float ang[3];
	if (StrEqual(kind, "drop"))
	{
		ang[1] = Supply_RandomYaw();
		SupplyDrop_Create(g_flSpot, ang);
	}
	else if (StrEqual(kind, "chest"))
	{
		DataPack pack = new DataPack();
		pack.WriteFloat(g_flSpot[0]);
		pack.WriteFloat(g_flSpot[1]);
		pack.WriteFloat(g_flSpot[2]);
		Timer_SupplyChestDrop(null, pack);
		delete pack;
	}
	else if (StrEqual(kind, "vault"))
	{
		Vault_Create(g_flSpot);
	}
	else if (StrEqual(kind, "bag") || StrEqual(kind, "box"))
	{
		Container_Create(StrEqual(kind, "bag") ? CONTAINER_TRASHBAG : CONTAINER_CARDBOARDBOX, g_flSpot);
	}
	else
	{
		Faucet_Create(g_flSpot, StringToInt(which), "", "test", 7.5, false);
	}
	CreateTimer(3.0, Shape_Landed, _, TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Handled;
}

public Action Shape_Blast(int args)
{
	g_iBlast = 0;
	g_iBlastBad = 0;
	Shape_BotHurts(false); // the explosions next to it do not kill it
	CreateTimer(0.15, Shape_NextBlast, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Handled;
}

/** An explosion 12 units off the surface, from 10 directions at 3 heights. */
public Action Shape_NextBlast(Handle timer)
{
	int prop = EntRefToEntIndex(g_iProp);
	if (prop == INVALID_ENT_REFERENCE || g_iBlast >= BLASTS)
	{
		Shape_BotHurts(true);
		LogMessage("Shape test: %s: %d of %d explosions did not hurt it once", g_sName, g_iBlastBad, g_iBlast);
		return Plugin_Stop;
	}
	float pos[3], mins[3], maxs[3], at[3];
	GetEntPropVector(prop, Prop_Data, "m_vecAbsOrigin", pos);
	GetEntPropVector(prop, Prop_Send, "m_vecMins", mins);
	GetEntPropVector(prop, Prop_Send, "m_vecMaxs", maxs);
	float direction = 36.0 * (g_iBlast % 10) + 7.0;
	float z = pos[2] + mins[2] + (maxs[2] - mins[2]) * (0.15 + 0.35 * (g_iBlast / 10));
	g_iBlast++;
	float stop = Shape_Stop(prop, pos, direction, 0.0, z, 0.0, 0.0, MASK_TF_SHOT);
	while (stop == MISS && z - 5.0 > pos[2] + mins[2]) // a bow on top is thin: the nearest height below that has something
	{
		z -= 5.0;
		stop = Shape_Stop(prop, pos, direction, 0.0, z, 0.0, 0.0, MASK_TF_SHOT);
	}
	if (stop == MISS)
	{
		LogError("Shape test: %s: nothing at %.0f degrees, height %.0f", g_sName, direction, z - pos[2]);
		return Plugin_Continue;
	}
	at[0] = pos[0] + Cosine(DegToRad(direction)) * (stop + 12.0);
	at[1] = pos[1] + Sine(DegToRad(direction)) * (stop + 12.0);
	at[2] = z;
	int blast = CreateEntityByName("env_explosion");
	DispatchKeyValueVector(blast, "origin", at);
	DispatchKeyValueInt(blast, "iMagnitude", BLAST_DAMAGE);
	DispatchKeyValueInt(blast, "iRadiusOverride", 146);
	DispatchSpawn(blast);
	int before = GetEntProp(prop, Prop_Data, "m_iHealth");
	AcceptEntityInput(blast, "Explode");
	int lost = before - GetEntProp(prop, Prop_Data, "m_iHealth");
	if (lost < 1 || lost > BLAST_DAMAGE + 1)
	{
		g_iBlastBad++;
		LogMessage("Shape test: %s: an explosion of %d at %.0f degrees, height %.0f took %d health", g_sName, BLAST_DAMAGE, direction, z - pos[2], lost);
	}
	return Plugin_Continue;
}

int Shape_Bot()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && IsPlayerAlive(client))
		{
			return client;
		}
	}
	LogError("Shape test: the bot is missing");
	return 0;
}

void Shape_BotHurts(bool hurts)
{
	int client = Shape_Bot();
	if (client != 0)
	{
		SetEntProp(client, Prop_Data, "m_takedamage", hurts ? 2 : 0);
	}
}

/** Put the bot on the ground `away` units from the prop's middle, where it has the most room; it looks at the prop. */
bool Shape_PutBot(int client, int prop, float away)
{
	static const float mins[3] = { -24.5, -24.5, 0.0 };
	static const float maxs[3] = { 24.5, 24.5, 82.0 };
	float middle[3], from[3], to[3];
	GetEntPropVector(prop, Prop_Data, "m_vecAbsOrigin", middle);
	for (float yaw = 0.0; yaw < 360.0; yaw += 30.0)
	{
		from[0] = middle[0] - Cosine(DegToRad(yaw)) * away;
		from[1] = middle[1] - Sine(DegToRad(yaw)) * away;
		from[2] = g_flSpot[2] + 60.0;
		to = from;
		to[2] -= 90.0;
		TR_TraceHullFilter(from, to, mins, maxs, MASK_PLAYERSOLID, Trace_WorldOnly);
		if (TR_StartSolid() || !TR_DidHit())
		{
			continue;
		}
		TR_GetEndPosition(from);
		from[2] += 20.0;
		to[0] = g_flSpot[0];
		to[1] = g_flSpot[1];
		to[2] = from[2];
		TR_TraceHullFilter(from, to, mins, maxs, MASK_PLAYERSOLID, Trace_WorldOnly);
		if (!TR_DidHit())
		{
			from[2] -= 19.0;
			g_flWalkYaw = yaw;
			TeleportEntity(client, from, NULL_VECTOR, view_as<float>({ 0.0, 0.0, 0.0 }));
			return true;
		}
	}
	LogError("Shape test: %s: no room for the bot", g_sName);
	return false;
}

public Action Shape_Walk(int args)
{
	int client = Shape_Bot();
	int prop = EntRefToEntIndex(g_iProp);
	if (client == 0 || prop == INVALID_ENT_REFERENCE || !Shape_PutBot(client, prop, 230.0))
	{
		return Plugin_Handled;
	}
	g_flWalkUntil = GetGameTime() + 5.0; // Shape_Walked ends it: its AI steps aside as soon as nobody steers it
	g_flWalkJitter = 0.0;
	CreateTimer(0.5, Shape_Walking, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	CreateTimer(4.1, Shape_Walked, _, TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Handled;
}

/** The way it takes, for when it does not end at the prop. */
public Action Shape_Walking(Handle timer)
{
	int client = Shape_Bot();
	if (GetGameTime() >= g_flWalkUntil || client == 0)
	{
		return Plugin_Stop;
	}
	float pos[3], speed[3];
	GetClientAbsOrigin(client, pos);
	GetEntPropVector(client, Prop_Data, "m_vecAbsVelocity", speed);
	LogMessage("Shape test: %s: walks at %.0f degrees, is at %.0f %.0f %.0f with speed %.0f %.0f %.0f; its AI wanted buttons %d, %.0f ahead, %.0f aside",
		g_sName, g_flWalkYaw, pos[0], pos[1], pos[2], speed[0], speed[1], speed[2], g_iAiButtons, g_flAiMove[0], g_flAiMove[1]);
	return Plugin_Continue;
}

public Action Shape_Walked(Handle timer)
{
	int prop = EntRefToEntIndex(g_iProp);
	g_flWalkUntil = 0.0;
	float pos[3], middle[3];
	GetClientAbsOrigin(Shape_Bot(), pos);
	GetEntPropVector(prop, Prop_Data, "m_vecAbsOrigin", middle);
	float stop = Shape_Stop(prop, middle, g_flWalkYaw + 180.0, 0.0, pos[2] + 1.0, 24.5, 80.0, MASK_PLAYERSOLID);
	float away = SquareRoot(Pow(pos[0] - middle[0], 2.0) + Pow(pos[1] - middle[1], 2.0));
	LogMessage("Shape test: %s: the bot stops %.1f from its middle, %.1f from the boxes, and moves %.2f a tick there", g_sName, away, away - stop, g_flWalkJitter);
	return Plugin_Stop;
}

public Action Shape_Fire(int args)
{
	int client = Shape_Bot();
	int prop = EntRefToEntIndex(g_iProp);
	int slot = GetCmdArgInt(1);
	if (client == 0 || prop == INVALID_ENT_REFERENCE || !Shape_PutBot(client, prop, slot == 2 ? 150.0 : 230.0))
	{
		return Plugin_Handled;
	}
	int weapon = GetPlayerWeaponSlot(client, slot);
	if (weapon != -1)
	{
		SetEntPropEnt(client, Prop_Send, "m_hActiveWeapon", weapon);
	}
	g_iHurt = 0;
	g_iHurtMost = 0;
	Shape_BotHurts(false); // its own rockets
	g_flFireUntil = GetGameTime() + 3.0;
	if (slot == 2)
	{
		g_flWalkUntil = g_flFireUntil; // up to the prop
	}
	DataPack pack;
	CreateDataTimer(4.0, Shape_Fired, pack, TIMER_FLAG_NO_MAPCHANGE);
	pack.WriteCell(slot);
	pack.WriteCell(GetEntProp(prop, Prop_Data, "m_iHealth"));
	return Plugin_Handled;
}

public Action Shape_Fired(Handle timer, DataPack pack)
{
	Shape_BotHurts(true);
	pack.Reset();
	int slot = pack.ReadCell(), before = pack.ReadCell();
	int prop = EntRefToEntIndex(g_iProp);
	int lost = prop == INVALID_ENT_REFERENCE ? 0 : before - GetEntProp(prop, Prop_Data, "m_iHealth");
	LogMessage("Shape test: %s: weapon %d took %d health in %d hits, at most %d at once", g_sName, slot, lost, g_iHurt, g_iHurtMost);
	return Plugin_Stop;
}

/** The health bar's event: the prop, not one of its boxes. */
public void Shape_OnHurt(Event event, const char[] name, bool dontBroadcast)
{
	if (event.GetInt("entindex") != EntRefToEntIndex(g_iProp))
	{
		LogError("Shape test: the health bar is told about entity %d", event.GetInt("entindex"));
		return;
	}
	int damage = event.GetInt("damageamount");
	g_iHurt++;
	g_iHurtMost = damage > g_iHurtMost ? damage : g_iHurtMost;
}

public Action OnPlayerRunCmd(int client, int &buttons, int &impulse, float vel[3], float angles[3], int &weapon)
{
	bool walk = GetGameTime() < g_flWalkUntil, fire = GetGameTime() < g_flFireUntil;
	if ((!walk && !fire) || client != Shape_Bot())
	{
		return Plugin_Continue;
	}
	// its AI goes on (nb_stop does not reach it here): none of its steps, jumps and turns count
	g_iAiButtons = buttons;
	g_flAiMove = vel;
	buttons = 0;
	vel[0] = vel[1] = vel[2] = 0.0;
	angles[0] = 0.0;
	angles[1] = g_flWalkYaw;
	angles[2] = 0.0;
	TeleportEntity(client, NULL_VECTOR, angles, NULL_VECTOR);
	if (walk)
	{
		float pos[3];
		GetClientAbsOrigin(client, pos);
		float moved = GetVectorDistance(pos, g_flWalkLast);
		if (GetGameTime() > g_flWalkUntil - 2.0 && moved > g_flWalkJitter)
		{
			g_flWalkJitter = moved;
		}
		g_flWalkLast = pos;
		vel[0] = 400.0;
		buttons |= IN_FORWARD;
	}
	if (fire)
	{
		buttons |= IN_ATTACK;
	}
	return Plugin_Changed;
}

public Action Shape_Break(int args)
{
	int prop = EntRefToEntIndex(g_iProp);
	int box = EntRefToEntIndex(g_iBoxes[0]);
	int client = Shape_Bot();
	if (prop == INVALID_ENT_REFERENCE || box == INVALID_ENT_REFERENCE || client == 0)
	{
		LogError("Shape test: nothing to break");
		return Plugin_Handled;
	}
	SetEntProp(prop, Prop_Data, "m_iHealth", 50);
	DataPack pack;
	CreateDataTimer(1.0, Shape_Broken, pack, TIMER_FLAG_NO_MAPCHANGE);
	pack.WriteCell(Shape_Pickups());
	SDKHooks_TakeDamage(box, client, client, 90.0, DMG_BULLET, -1, NULL_VECTOR, NULL_VECTOR, false);
	return Plugin_Handled;
}

public Action Shape_Broken(Handle timer, DataPack pack)
{
	pack.Reset();
	int before = pack.ReadCell();
	int left = EntRefToEntIndex(g_iProp) == INVALID_ENT_REFERENCE ? 0 : 1;
	for (int i = 0; i < g_iBoxCount; i++)
	{
		left += EntRefToEntIndex(g_iBoxes[i]) == INVALID_ENT_REFERENCE ? 0 : 1;
	}
	LogMessage("Shape test: %s broken: %d entities of it left, %d more pickups", g_sName, left, Shape_Pickups() - before);
	return Plugin_Stop;
}

public Action Shape_Clear(int args)
{
	int prop = Shape_Find();
	if (prop != -1)
	{
		AcceptEntityInput(GetEntPropEnt(prop, Prop_Data, "m_pParent"), "KillHierarchy");
	}
	int entity = -1;
	while ((entity = FindEntityByClassname(entity, "tf_halloween_pickup")) != -1)
	{
		RemoveEntity(entity);
	}
	return Plugin_Handled;
}
