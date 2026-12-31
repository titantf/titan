// titan-server: gameplay fixes (legacy titan/fix/*).
// - ghost fix: a living player without a class is moved to spectator (5 s);
// - unassigned fix: players stuck in team "unassigned" are auto-assigned (5 s);
// - `!fix` / `!stats`: before a round starts or between MvM waves, switch class and back after 1 s
//   to drop stale x10 attribute multipliers from weapons.
// - weapons nobody holds: a loadout weapon a stuck player could not pick up
//   (Fixes_IsOrphanWeapon) is removed when two scans 5 s apart find it, so it
//   cannot pile up until the map ends and fill the edict table (#39).
//   `titan_fix_orphan_weapons 0` turns it off.
// titan/fix/fox.sp was already dead (empty timer, commented hook): dropped.

#define FIX_MAX_EDICTS 2048

TFClassType g_FixClass[MAXPLAYERS + 1];
ConVar g_cvFixOrphanWeapons;
int g_FixOrphanSeen[FIX_MAX_EDICTS + 1];   // entity reference found ownerless by the last scan
int g_FixOrphansRemoved;                   // this map

void Fixes_Init()
{
	RegConsoleCmd("sm_fix", Command_FixStats, "Restore your weapon stats (before the round starts, or between MvM waves).");
	RegConsoleCmd("sm_stats", Command_FixStats, "Restore your weapon stats (before the round starts, or between MvM waves).");
	g_cvFixOrphanWeapons = CreateConVar("titan_fix_orphan_weapons", "1", "1 = remove weapons left in the world with nobody holding them (loadout weapons a stuck player could not pick up).", _, true, 0.0, true, 1.0);
}

static int s_iFixPending[MAXPLAYERS + 1];   // userid of the player !fix is switching back (0 = none)

void Fixes_OnMapStart()
{
	CreateTimer(5.0, Timer_GhostFix, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	CreateTimer(5.0, Timer_UnassignedFix, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	for (int i = 0; i <= FIX_MAX_EDICTS; i++)
	{
		g_FixOrphanSeen[i] = INVALID_ENT_REFERENCE;
	}
	g_FixOrphansRemoved = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		s_iFixPending[client] = 0; // a map change drops the timer that switches back
	}
	CreateTimer(5.0, Timer_OrphanWeapons, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_OrphanWeapons(Handle timer)
{
	if (!g_cvFixOrphanWeapons.BoolValue)
	{
		return Plugin_Continue;
	}
	int removed;
	char firstClass[64];
	float firstAt[3];
	int entity = -1;
	while ((entity = FindEntityByClassname(entity, "tf_weapon_*")) != -1)
	{
		if (entity <= MaxClients || entity > FIX_MAX_EDICTS || !HasEntProp(entity, Prop_Send, "m_hOwner"))
		{
			continue;
		}
		int ref = EntIndexToEntRef(entity);
		if (!Fixes_IsOrphanWeapon(GetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity"), GetEntPropEnt(entity, Prop_Send, "m_hOwner"),
			GetEntPropEnt(entity, Prop_Send, "moveparent"), GetEntProp(entity, Prop_Send, "m_nSolidType"), GetEntProp(entity, Prop_Send, "m_fEffects")))
		{
			g_FixOrphanSeen[entity] = INVALID_ENT_REFERENCE;
			continue;
		}
		if (g_FixOrphanSeen[entity] != ref)
		{
			// First sighting: a plugin may still be about to hand it out. Next scan decides.
			g_FixOrphanSeen[entity] = ref;
			continue;
		}
		if (removed == 0)
		{
			GetEntityClassname(entity, firstClass, sizeof(firstClass));
			GetEntPropVector(entity, Prop_Send, "m_vecOrigin", firstAt);
		}
		g_FixOrphanSeen[entity] = INVALID_ENT_REFERENCE;
		RemoveEntity(entity);
		removed++;
	}
	if (removed > 0)
	{
		g_FixOrphansRemoved += removed;
		LogMessage("Removed %d weapon(s) nobody holds (%d this map), first %s at %.0f %.0f %.0f",
			removed, g_FixOrphansRemoved, firstClass, firstAt[0], firstAt[1], firstAt[2]);
	}
	return Plugin_Continue;
}

public Action Timer_GhostFix(Handle timer)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && IsPlayerAlive(client) && TF2_GetPlayerClass(client) == TFClass_Unknown)
		{
			ChangeClientTeam(client, 1);
			PrintCenterText(client, "You were moved to spectator as you were stuck in an unknown class.");
		}
	}
	return Plugin_Continue;
}

public Action Timer_UnassignedFix(Handle timer)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && TF2_GetClientTeam(client) == TFTeam_Unassigned)
		{
			FakeClientCommandEx(client, "autoteam");
			FakeClientCommandEx(client, "sm_red");
		}
	}
	return Plugin_Continue;
}

public Action Command_FixStats(int client, int args)
{
	if (!Server_IsHuman(client))
	{
		return Plugin_Handled;
	}
	bool mvm = GameRules_GetProp("m_bPlayingMannVsMachine") != 0;
	if (!Fixes_RoundAllows(view_as<int>(GameRules_GetRoundState()), mvm))
	{
		ReplyToCommand(client, "%sYou cannot use this command while the round is running.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	if (mvm && GetEntProp(client, Prop_Send, "m_bInUpgradeZone") != 0)
	{
		// The game keeps bought upgrades per class: none may be bought while the class is another one.
		ReplyToCommand(client, "%sStep away from the upgrade station first.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	if (s_iFixPending[client] == GetClientUserId(client))
	{
		// Again within the second: the class now is the one in between, not the player's own.
		ReplyToCommand(client, "%sYour weapon stats are being restored.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	if (GetClientTeam(client) <= view_as<int>(TFTeam_Spectator) || TF2_GetPlayerClass(client) == TFClass_Unknown)
	{
		ReplyToCommand(client, "%sJoin a team and pick a class first.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	s_iFixPending[client] = GetClientUserId(client);
	g_FixClass[client] = TF2_GetPlayerClass(client);
	int next = view_as<int>(g_FixClass[client]) + 1;
	TF2_SetPlayerClass(client, view_as<TFClassType>(next > 9 ? 1 : next));
	CreateTimer(1.0, Timer_FixStats, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Handled;
}

public Action Timer_FixStats(Handle timer, any userId)
{
	int client = GetClientOfUserId(userId);
	if (client > 0 && IsClientInGame(client))
	{
		s_iFixPending[client] = 0;
		TF2_SetPlayerClass(client, g_FixClass[client]);
		PrintToChat(client, "%sYour weapon stats have been restored.", TITAN_CHAT_TAG);
	}
	return Plugin_Stop;
}
