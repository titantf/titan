// titan-infection: roles and teams. The humans are RED, the infected BLU. A player's role says where he belongs, and
// Players_Fix puts him there: after a spawn, and once a second for whoever slipped through.

#define PLAYERS_RISE_SECONDS 4    // a dead player is back after this
#define PLAYERS_CAMP_SECONDS 12   // a human may stay in a spawn room this long
#define PLAYERS_CAMP_DAMAGE 25.0  // a second after that

void Players_Hook()
{
	HookEvent("player_spawn", Players_OnSpawn);
	HookEvent("player_death", Players_OnDeath);
	HookEvent("post_inventory_application", Players_OnInventory);
	AddCommandListener(Players_OnJoinTeam, "jointeam");
	AddCommandListener(Players_OnJoinTeam, "autoteam");
}

void Players_Unhook()
{
	UnhookEvent("player_spawn", Players_OnSpawn);
	UnhookEvent("player_death", Players_OnDeath);
	UnhookEvent("post_inventory_application", Players_OnInventory);
	RemoveCommandListener(Players_OnJoinTeam, "jointeam");
	RemoveCommandListener(Players_OnJoinTeam, "autoteam");
}

void Players_SetRole(int client, InfectionRole role)
{
	if (role != InfectionRole_Infected)
	{
		Look_Clear(client);
		g_bFirst[client] = false;
	}
	g_Role[client] = role;
	g_iDeadFor[client] = 0;
	g_iCampFor[client] = 0;
}

/** Gives a player without a role one, and moves him to the team of his role. */
void Players_Fix(int client)
{
	if ((g_Phase != InfectionPhase_Prepare && g_Phase != InfectionPhase_Live) || !Inf_Plays(client))
	{
		return;
	}
	bool joined = g_Role[client] == InfectionRole_None;
	if (joined)
	{
		// Who comes in during a round joins the infected.
		Players_SetRole(client, g_Phase == InfectionPhase_Live ? InfectionRole_Infected : InfectionRole_Human);
	}
	int team = g_Role[client] == InfectionRole_Infected ? INF_TEAM_INFECTED : INF_TEAM_HUMANS;
	bool onTeam = GetClientTeam(client) == team;
	if (!onTeam && IsPlayerAlive(client))
	{
		Players_Move(client, team);
	}
	else if (Rules_ArmsInPlace(joined, g_Role[client], onTeam))
	{
		// His weapons were handed out before he had a role, and no new spawn follows (#4890).
		RequestFrame(Frame_PlayersArm, GetClientUserId(client));
	}
}

/** To `team` and into its spawn, alive or not, without a death. */
void Players_Move(int client, int team)
{
	if (GetClientTeam(client) != team)
	{
		if (IsPlayerAlive(client))
		{
			int life = GetEntProp(client, Prop_Send, "m_lifeState");
			SetEntProp(client, Prop_Send, "m_lifeState", 2);
			ChangeClientTeam(client, team);
			SetEntProp(client, Prop_Send, "m_lifeState", life);
		}
		else
		{
			ChangeClientTeam(client, team);
		}
	}
	TF2_RespawnPlayer(client);
}

void Players_Infect(int client, bool first)
{
	Players_SetRole(client, InfectionRole_Infected);
	g_bFirst[client] = first;
	if (first)
	{
		g_bWasFirst[client] = true;
	}
}

/** Once a second for every player who plays, before and during a round. */
void Players_Tick(int client)
{
	if (g_Phase != InfectionPhase_Prepare && g_Phase != InfectionPhase_Live)
	{
		return;
	}
	if (IsPlayerAlive(client))
	{
		g_iDeadFor[client] = 0;
		Players_Fix(client);
		if (g_Phase == InfectionPhase_Live && Inf_IsLivingHuman(client))
		{
			Players_Camp(client);
		}
		return;
	}
	if (++g_iDeadFor[client] < PLAYERS_RISE_SECONDS)
	{
		return;
	}
	g_iDeadFor[client] = 0;
	if (g_Role[client] == InfectionRole_None)
	{
		Players_SetRole(client, g_Phase == InfectionPhase_Live ? InfectionRole_Infected : InfectionRole_Human);
	}
	Players_Move(client, g_Role[client] == InfectionRole_Infected ? INF_TEAM_INFECTED : INF_TEAM_HUMANS);
}

/** The infected cannot follow into a spawn room, so a human cannot stay there. */
static void Players_Camp(int client)
{
	float pos[3];
	GetClientAbsOrigin(client, pos);
	if (!TitanSpots_InTrigger(pos, TITAN_SPOTS_ROOMS, 0.0))
	{
		g_iCampFor[client] = 0;
		return;
	}
	g_iCampFor[client]++;
	if (g_iCampFor[client] > PLAYERS_CAMP_SECONDS / 2)
	{
		PrintCenterText(client, "Leave the spawn room, it is not safe here!");
	}
	if (g_iCampFor[client] > PLAYERS_CAMP_SECONDS)
	{
		SDKHooks_TakeDamage(client, 0, 0, PLAYERS_CAMP_DAMAGE, DMG_PREVENT_PHYSICS_FORCE);
	}
}

public void Players_OnSpawn(Event event, const char[] name, bool dontBroadcast)
{
	RequestFrame(Frame_PlayersFix, event.GetInt("userid"));
}

public void Frame_PlayersFix(int userid)
{
	int client = GetClientOfUserId(userid);
	if (client > 0)
	{
		Players_Fix(client);
	}
}

/** Every real death of a human in a round makes one more infected, whatever killed him. */
public void Players_OnDeath(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client < 1 || g_Phase != InfectionPhase_Live || (event.GetInt("death_flags") & TF_DEATHFLAG_DEADRINGER) || !Inf_IsHuman(client))
	{
		return;
	}
	bool scientist = g_Role[client] == InfectionRole_Scientist;
	Players_Infect(client, false);
	if (scientist)
	{
		Samples_Forget(client);
		PrintToChatAll("%sA scientist is lost.", TITAN_PLAIN);
	}
	if (g_Kind == InfectionKind_Escape)
	{
		PrintCenterText(client, "You are a robot now. Get the humans!");
	}
	else
	{
		PrintCenterText(client, "You are infected. Get the humans!");
	}
	RequestFrame(Frame_RoundJudge); // the last human: won before anybody changes teams, so the win counts
}

public void Players_OnInventory(Event event, const char[] name, bool dontBroadcast)
{
	int userid = event.GetInt("userid");
	int client = GetClientOfUserId(userid);
	if (client > 0 && g_Role[client] == InfectionRole_Infected)
	{
		RequestFrame(Frame_PlayersArm, userid);
	}
}

/** The infected fight with their melee weapon alone. */
public void Frame_PlayersArm(int userid)
{
	int client = GetClientOfUserId(userid);
	if (client < 1 || g_Kind == InfectionKind_None || g_Role[client] != InfectionRole_Infected || !Inf_Plays(client)
		|| !IsPlayerAlive(client) || GetClientTeam(client) != INF_TEAM_INFECTED)
	{
		return;
	}
	for (int slot = 0; slot <= 5; slot++)
	{
		if (slot != TFWeaponSlot_Melee)
		{
			TF2_RemoveWeaponSlot(client, slot);
		}
	}
	int shield = -1; // worn, so in no slot: it would block damage and let them charge (#6426)
	while (TF2_GetPlayerClass(client) == TFClass_DemoMan && (shield = FindEntityByClassname(shield, "tf_wearable_demoshield")) != -1)
	{
		if (GetEntPropEnt(shield, Prop_Send, "m_hOwnerEntity") == client)
		{
			TF2_RemoveWearable(client, shield);
			break;
		}
	}
	int melee = GetPlayerWeaponSlot(client, TFWeaponSlot_Melee);
	if (melee > MaxClients)
	{
		SetEntPropEnt(client, Prop_Send, "m_hActiveWeapon", melee);
	}
	Look_Apply(client);
}

/** Nobody changes between RED and BLU himself; spectating and coming back are free (back means infected). */
public Action Players_OnJoinTeam(int client, const char[] command, int args)
{
	if (client < 1 || !IsClientInGame(client) || GetClientTeam(client) < INF_TEAM_HUMANS)
	{
		return Plugin_Continue;
	}
	char team[16];
	GetCmdArg(1, team, sizeof(team));
	if (strncmp(team, "spec", 4, false) == 0)
	{
		if (g_Phase == InfectionPhase_Live)
		{
			Samples_Forget(client);
		}
		Players_SetRole(client, InfectionRole_None);
		return Plugin_Continue;
	}
	PrintCenterText(client, "The teams follow the infection in this mode.");
	return Plugin_Handled;
}
