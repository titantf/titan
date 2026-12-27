
// The test's hands inside titan-missions: game/tests/contract-pay.sh appends this file to its own copy of
// titan-missions.sp. Never in a build for a live server.
//
//   cpay_pays <1 | 0>         a contract of sm_forcecontract pays as a drawn one does (1), or is a staff test (0, as live)
//   cpay_state                logs the running contract: "CPAY kind=<id or none> left= progress= goal= race= helpers= npcs= marks= fill="
//   cpay_left <seconds>       so much is left on the clock
//   cpay_almost               one short of the goal
//   cpay_npc [slot]           the Civilian, an Engineer or the Medic dies
//   cpay_follow <0 | 1 | 2>   nobody, the Persons of the contract's team, or three enemies stay at the objective
//   cpay_wall                 a locker stands in the Civilian's way for 20 seconds
//   cpay_kill <n> [team]      Persons of the contract's team (or this one) kill n enemies of the class it wants
//   cpay_draw <kind>          the next draw is due now, and only this kind has a weight

ConVar g_cvCpayPays;
int g_iCpayFollow;
int g_iCpayTurn;

void Cpay_Init()
{
	g_cvCpayPays = CreateConVar("cpay_pays", "1", "Test: a forced team contract pays.");
	RegServerCmd("cpay_state", Cpay_CommandState);
	RegServerCmd("cpay_left", Cpay_CommandLeft);
	RegServerCmd("cpay_almost", Cpay_CommandAlmost);
	RegServerCmd("cpay_npc", Cpay_CommandNpc);
	RegServerCmd("cpay_follow", Cpay_CommandFollow);
	RegServerCmd("cpay_wall", Cpay_CommandWall);
	RegServerCmd("cpay_kill", Cpay_CommandKill);
	RegServerCmd("cpay_draw", Cpay_CommandDraw);
	CreateTimer(0.5, Cpay_FollowTimer, _, TIMER_REPEAT);
}

/** Stands where sm_forcecontract sets g_bContractForced to true. */
bool Cpay_Forced()
{
	return !g_cvCpayPays.BoolValue;
}

public Action Cpay_CommandState(int args)
{
	int helpers = 0;
	int npcs = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsClientInGame(client))
		{
			continue;
		}
		char name[MAX_NAME_LENGTH];
		GetClientName(client, name, sizeof(name));
		helpers += g_bSqContributor[client] ? 1 : 0;
		npcs += g_bSqBot[client] || StrContains(name, "Civilian") != -1 || StrContains(name, "Engineer") != -1 || StrContains(name, "Medic") != -1 ? 1 : 0;
	}
	int marks = 0;
	int fill = 0;
	int marker = -1;
	while ((marker = FindEntityByClassname(marker, "entity_revive_marker")) != -1)
	{
		if (GetEntProp(marker, Prop_Send, "m_iTeamNum") == 2) // the enemy's dead leave some too
		{
			marks++;
			fill = SideQuest_Percent(float(GetEntProp(marker, Prop_Data, "m_iHealth")), float(GetEntProp(marker, Prop_Data, "m_iMaxHealth")));
		}
	}
	bool on = SideQuest_IsActive();
	LogMessage("CPAY kind=%s left=%d progress=%d goal=%d race=%d helpers=%d npcs=%d marks=%d fill=%d", on ? g_sSqKindIds[g_iSqKind] : "none",
		on ? SideQuest_Left() : 0, on ? RoundToFloor(g_flSqProgress) : 0, on ? RoundToFloor(g_flSqGoal) : 0, on && g_bSqRace ? 1 : 0,
		helpers, npcs, marks, fill);
	return Plugin_Handled;
}

public Action Cpay_CommandLeft(int args)
{
	g_flSqEndsAt = GetGameTime() + float(GetCmdArgInt(1));
	return Plugin_Handled;
}

public Action Cpay_CommandAlmost(int args)
{
	g_flSqProgress = g_flSqGoal - 1.0;
	return Plugin_Handled;
}

public Action Cpay_CommandNpc(int args)
{
	int npc = SideQuestNpc_Get(args > 0 ? GetCmdArgInt(1) : 0);
	if (npc > 0 && IsClientInGame(npc) && IsPlayerAlive(npc))
	{
		ForcePlayerSuicide(npc);
	}
	LogMessage("CPAY npc %s", npc > 0 && IsClientInGame(npc) && !IsPlayerAlive(npc) ? "died" : "did not die");
	return Plugin_Handled;
}

public Action Cpay_CommandWall(int args)
{
	int npc = SideQuestNpc_Get(0);
	if (npc <= 0 || !IsClientInGame(npc) || !IsPlayerAlive(npc))
	{
		LogMessage("CPAY no wall: no Civilian");
		return Plugin_Handled;
	}
	float at[3];
	float look[3];
	float ahead[3];
	GetClientAbsOrigin(npc, at);
	GetClientEyeAngles(npc, look);
	look[0] = 0.0;
	GetAngleVectors(look, ahead, NULL_VECTOR, NULL_VECTOR);
	at[0] += ahead[0] * 70.0;
	at[1] += ahead[1] * 70.0;
	PrecacheModel("models/props_gameplay/resupply_locker.mdl");
	int wall = CreateEntityByName("prop_dynamic_override");
	DispatchKeyValue(wall, "model", "models/props_gameplay/resupply_locker.mdl");
	DispatchKeyValue(wall, "solid", "2"); // a box
	TeleportEntity(wall, at, look, NULL_VECTOR);
	DispatchSpawn(wall);
	SetVariantString("OnUser1 !self:Kill::20:1");
	AcceptEntityInput(wall, "AddOutput");
	AcceptEntityInput(wall, "FireUser1");
	LogMessage("CPAY wall");
	return Plugin_Handled;
}

public Action Cpay_CommandFollow(int args)
{
	g_iCpayFollow = GetCmdArgInt(1);
	return Plugin_Handled;
}

static void Cpay_Put(int client, const float spot[3], float apart)
{
	float at[3];
	float zero[3];
	GetClientAbsOrigin(client, at);
	if (GetVectorDistance(at, spot) > apart)
	{
		TeleportEntity(client, spot, NULL_VECTOR, zero);
	}
}

public Action Cpay_FollowTimer(Handle timer)
{
	float spot[3];
	if (g_iCpayFollow == 0 || !SideQuest_IsActive())
	{
		return Plugin_Continue;
	}
	bool lies = g_iSqKind == SQ_KIND_MEDIC && SideQuestMedic_Lies(0, spot);
	if (!lies && !SideQuestNpc_ObjectiveSpot(spot))
	{
		return Plugin_Continue;
	}
	int enemies = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (SideQuest_IsLiving(client, g_iSqTeam) && QL_IsHuman(client))
		{
			float at[3];
			GetClientAbsOrigin(client, at);
			if (g_iCpayFollow == 1)
			{
				Cpay_Put(client, spot, lies ? 40.0 : 150.0);
			}
			else if (GetVectorDistance(at, spot) < 600.0)
			{
				TF2_RespawnPlayer(client);
			}
		}
		else if (g_iCpayFollow == 2 && enemies < 3 && SideQuest_IsLiving(client, SideQuest_Enemy(g_iSqTeam)))
		{
			enemies++;
			Cpay_Put(client, spot, 150.0);
		}
	}
	return Plugin_Continue;
}

/** The living Persons of `team` take turns, so that each becomes a helper. */
static int Cpay_Killer(int team)
{
	int persons[MAXPLAYERS + 1];
	int count = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (SideQuest_IsLiving(client, team) && QL_IsHuman(client))
		{
			persons[count++] = client;
		}
	}
	return count > 0 ? persons[g_iCpayTurn++ % count] : 0;
}

public Action Cpay_CommandKill(int args)
{
	int want = GetCmdArgInt(1);
	int team = args > 1 ? GetCmdArgInt(2) : g_iSqTeam;
	int wanted = g_bSqRace ? g_iSqDuelClass[team] : g_iSqTargetClass;
	int killed = 0;
	for (int client = 1; client <= MaxClients && killed < want; client++)
	{
		int killer = 0;
		if (!SideQuest_IsLiving(client, SideQuest_Enemy(team)) || QL_IsHuman(client) || view_as<int>(TF2_GetPlayerClass(client)) != wanted
			|| (killer = Cpay_Killer(team)) == 0)
		{
			continue;
		}
		TF2_RemoveCondition(client, TFCond_Ubercharged);
		TF2_RemoveCondition(client, TFCond_UberchargedHidden);
		TF2_RemoveCondition(client, TFCond_UberchargedCanteen);
		SDKHooks_TakeDamage(client, killer, killer, 1000000.0, DMG_BULLET, -1, NULL_VECTOR, NULL_VECTOR, false);
		killed += IsPlayerAlive(client) ? 0 : 1;
	}
	LogMessage("CPAY killed %d of %d", killed, want);
	return Plugin_Handled;
}

public Action Cpay_CommandDraw(int args)
{
	char only[16];
	char list[512];
	GetCmdArg(1, only, sizeof(only));
	for (int kind = 0; kind < SQ_KIND_COUNT; kind++)
	{
		Format(list, sizeof(list), "%s%s%s=%d", list, kind == 0 ? "" : ",", g_sSqKindIds[kind], StrEqual(g_sSqKindIds[kind], only) ? 1000 : 0);
	}
	FindConVar("titan_sidequests_weights").SetString(list);
	FindConVar("titan_sidequests_random").SetBool(true);
	g_flSqNextDraw = GetGameTime();
	return Plugin_Handled;
}
