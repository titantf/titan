// What the test looks at: the end of a round, the scramble and the new round (x1000-scramble-test.sp).

// ---- the end of a round

public void Event_Win(Event event, const char[] name, bool dontBroadcast)
{
	if (!g_bOn)
	{
		return;
	}
	SetPhase(Phase_RoundEnd);
	g_iWinner = event.GetInt("team");
	LogMessage("SCR round %d won by team %d", g_iRound, g_iWinner);
	float bonus = FindConVar("mp_bonusroundtime").FloatValue;
	bonus = bonus < 5.0 ? 5.0 : bonus;
	CreateTimer(1.0, Timer_Humiliation, g_iRound, TIMER_FLAG_NO_MAPCHANGE);
	CreateTimer(bonus - PREPARE, Timer_Prepare, g_iRound, TIMER_FLAG_NO_MAPCHANGE);
	CreateTimer(bonus - 1.5, Timer_Taunt, g_iRound, TIMER_FLAG_NO_MAPCHANGE);
	CreateTimer(bonus - 0.3, Timer_Before, g_iRound, TIMER_FLAG_NO_MAPCHANGE);
}

/** Winners have critical hits, losers have none, and nobody is in god mode. */
public Action Timer_Humiliation(Handle timer, int round)
{
	if (round != g_iRound)
	{
		return Plugin_Stop;
	}
	int living, crits, gods;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Plays(client) || !IsPlayerAlive(client))
		{
			continue;
		}
		living++;
		crits += TF2_IsPlayerInCondition(client, TFCond_CritOnWin) != (GetClientTeam(client) == g_iWinner) ? 1 : 0;
		gods += GetEntProp(client, Prop_Data, "m_takedamage") != 2 ? 1 : 0;
	}
	Verdict(living > 0 && crits == 0, "round %d, humiliation: only the winners have critical hits (%d living, %d wrong)", g_iRound, living, crits);
	Verdict(living > 0 && gods == 0, "round %d, humiliation: nobody is in god mode (%d are)", g_iRound, gods);
	return Plugin_Stop;
}

/** Some are dead, some have an effect that would last, and each team has a sentry. The winners' Engineer carries theirs. */
public Action Timer_Prepare(Handle timer, int round)
{
	if (round != g_iRound)
	{
		return Plugin_Stop;
	}
	for (int team = RED; team <= BLU; team++)
	{
		int n;
		bool sentry;
		for (int client = 1; client <= MaxClients; client++)
		{
			if (!Plays(client) || GetClientTeam(client) != team || !IsPlayerAlive(client) || IsPerson(client))
			{
				continue;
			}
			if (!sentry && TF2_GetPlayerClass(client) == TFClass_Engineer)
			{
				sentry = true;
				Sentry(client);
				continue;
			}
			if (n < 2)
			{
				ForcePlayerSuicide(client);
			}
			else if (n - 2 < sizeof(g_iConds))
			{
				TF2_AddCondition(client, g_iConds[n - 2], 60.0);
			}
			n++;
		}
	}
	return Plugin_Stop;
}

void Sentry(int client)
{
	float at[3], look[3], ahead[3];
	GetClientAbsOrigin(client, at);
	GetClientEyeAngles(client, look);
	look[0] = 20.0;
	look[2] = 0.0;
	GetAngleVectors(look, ahead, NULL_VECTOR, NULL_VECTOR);
	at[0] += ahead[0] * 70.0;
	at[1] += ahead[1] * 70.0;
	int team = GetClientTeam(client);
	int sentry = CreateEntityByName("obj_sentrygun");
	TeleportEntity(sentry, at, NULL_VECTOR, NULL_VECTOR);
	SetEntProp(sentry, Prop_Send, "m_iTeamNum", team);
	DispatchSpawn(sentry);
	AcceptEntityInput(sentry, "SetBuilder", client);
	SetEntPropEnt(sentry, Prop_Send, "m_hBuilder", client);
	if (team == g_iWinner)
	{
		TeleportEntity(client, NULL_VECTOR, look, NULL_VECTOR);
		g_iCarrier = GetClientUserId(client);
	}
}

public Action Timer_Taunt(Handle timer, int round)
{
	for (int team = RED; team <= BLU && round == g_iRound; team++)
	{
		int n;
		for (int client = MaxClients; client > 0 && n < 3; client--)
		{
			if (Plays(client) && GetClientTeam(client) == team && IsPlayerAlive(client) && GetClientUserId(client) != g_iCarrier)
			{
				FakeClientCommand(client, "taunt");
				n++;
			}
		}
	}
	return Plugin_Stop;
}

/** What the new round meets. */
public Action Timer_Before(Handle timer, int round)
{
	if (round != g_iRound)
	{
		return Plugin_Stop;
	}
	g_iCarrier = 0;
	int dead, taunts, carried, effects, wrong;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Plays(client))
		{
			continue;
		}
		dead += IsPlayerAlive(client) ? 0 : 1;
		taunts += TF2_IsPlayerInCondition(client, TFCond_Taunting) ? 1 : 0;
		carried += GetEntProp(client, Prop_Send, "m_bCarryingObject") ? 1 : 0;
		effects += HasEffect(client) ? 1 : 0;
	}
	LogMessage("SCR before the new round: dead=%d taunting=%d carrying=%d effects=%d buildings=%d", dead, taunts, carried, effects, Things(wrong));
	if (!carried)
	{
		LogMessage("SCR not tried: round %d ends with an Engineer who carries a building", g_iRound);
	}
	return Plugin_Stop;
}

bool HasEffect(int client)
{
	for (int i = 0; i < sizeof(g_iConds); i++)
	{
		if (TF2_IsPlayerInCondition(client, g_iConds[i]))
		{
			return true;
		}
	}
	return false;
}

/** How many buildings there are; `wrong` = buildings and projectiles on another team than their owner. */
int Things(int &wrong)
{
	int buildings;
	char class[64];
	wrong = 0;
	for (int entity = MaxClients + 1; entity < GetMaxEntities(); entity++)
	{
		if (!IsValidEntity(entity) || !GetEntityClassname(entity, class, sizeof(class)))
		{
			continue;
		}
		int owner = -1;
		if (strncmp(class, "obj_", 4) == 0)
		{
			owner = GetEntPropEnt(entity, Prop_Send, "m_hBuilder");
			buildings++;
		}
		else if (strncmp(class, "tf_projectile_", 14) == 0)
		{
			owner = GetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity");
		}
		if (owner > 0 && owner <= MaxClients && IsClientInGame(owner) && GetClientTeam(owner) != GetEntProp(entity, Prop_Send, "m_iTeamNum"))
		{
			wrong++;
		}
	}
	return buildings;
}

// ---- the scramble: every player goes to the spectators and then to a team, all in one frame and marked as silent

public void Event_Team(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (!g_bOn || !client || !event.GetBool("silent") || event.GetInt("team") != 1)
	{
		return;
	}
	if (!g_bScrambling)
	{
		g_bScrambling = true;
		SetPhase(Phase_Scramble);
		for (int i = 1; i <= MaxClients; i++)
		{
			g_iTeamWas[i] = g_iTeamLast[i];
			g_iMoves[i] = 0;
		}
		RequestFrame(Frame_Scrambled);
	}
	g_iMoves[client]++;
}

public void Frame_Scrambled()
{
	g_bScrambling = false;
	g_iScrambles++;
	int players, other, changed, lost, watchers;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsClientInGame(client) || g_iTeamWas[client] < 0)
		{
			continue;
		}
		if (g_iTeamWas[client] < RED)
		{
			watchers++;
			other += g_iMoves[client] || GetClientTeam(client) != g_iTeamWas[client] ? 1 : 0;
			continue;
		}
		players++;
		lost += g_iMoves[client] < 1 || !Plays(client) ? 1 : 0;
		changed += GetClientTeam(client) != g_iTeamWas[client] ? 1 : 0;
	}
	int red = CountTeam(RED), blu = CountTeam(BLU);
	LogMessage("SCR scramble %d: %d players, %d changed teams, now %d RED and %d BLU", g_iScrambles, players, changed, red, blu);
	Verdict(players >= 20 && lost == 0, "scramble %d: all %d players were moved and still play (%d wrong)", g_iScrambles, players, lost);
	Verdict(changed > 0, "scramble %d: the teams are other ones", g_iScrambles);
	if (watchers)
	{
		Verdict(other == 0, "scramble %d: the %d without a team stay out of it (%d wrong)", g_iScrambles, watchers, other);
	}
	else
	{
		LogMessage("SCR not tried: scramble %d met nobody without a team", g_iScrambles);
	}
	Verdict(red - blu <= 1 && blu - red <= 1, "scramble %d: the teams are even, %d to %d", g_iScrambles, red, blu);
}

// ---- the new round

public void Event_Start(Event event, const char[] name, bool dontBroadcast)
{
	if (!g_bOn)
	{
		return;
	}
	g_iRound++;
	SetPhase(Phase_Restart);
	RequestFrame(Frame_Started, g_iRound);
	CreateTimer(SETTLED, Timer_Settled, g_iRound, TIMER_FLAG_NO_MAPCHANGE);
	CreateTimer(XP_SECONDS, Timer_Old, g_iRound, TIMER_FLAG_NO_MAPCHANGE);
}

/** Nothing of the old round is left. */
public void Frame_Started(int round)
{
	int dead, taunts, carried, effects, crits, gods, wrong;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Plays(client))
		{
			continue;
		}
		if (!IsPlayerAlive(client))
		{
			dead++;
			continue;
		}
		taunts += TF2_IsPlayerInCondition(client, TFCond_Taunting) ? 1 : 0;
		carried += GetEntProp(client, Prop_Send, "m_bCarryingObject") ? 1 : 0;
		effects += HasEffect(client) ? 1 : 0;
		crits += TF2_IsPlayerInCondition(client, TFCond_CritOnWin) ? 1 : 0;
		gods += GetEntProp(client, Prop_Data, "m_takedamage") != 2 ? 1 : 0;
	}
	int buildings = Things(wrong);
	Verdict(dead == 0, "round %d: everybody on RED and BLU lives (%d do not)", round, dead);
	Verdict(taunts + effects + crits + gods == 0, "round %d: no taunt (%d), effect (%d), critical hits (%d) or god mode (%d) is left", round, taunts, effects, crits, gods);
	Verdict(carried + buildings + wrong == 0, "round %d: no carried building (%d), building (%d) or projectile of another team (%d) is left",
		round, carried, buildings, wrong);
	int away = FlagsAway();
	Verdict(away == 0, "round %d: the flags are in their places (%d are not)", round, away);
}

public Action Timer_Old(Handle timer, int round)
{
	if (round == g_iRound)
	{
		LogMessage("SCR round %d is old enough for XP", round);
	}
	return Plugin_Stop;
}

/** Before scr_start: the ammo of players who come in, whose weapons are new. */
public void Event_Spawn(Event event, const char[] name, bool dontBroadcast)
{
	if (!g_bOn)
	{
		CreateTimer(SETTLED, Timer_Fresh, event.GetInt("userid"), TIMER_FLAG_NO_MAPCHANGE);
	}
}

public Action Timer_Fresh(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (g_bOn || !client || !Plays(client) || !IsPlayerAlive(client))
	{
		return Plugin_Stop;
	}
	char key[24];
	for (int slot = 0; slot < 3; slot++)
	{
		int weapon = GetPlayerWeaponSlot(client, slot), least;
		if (weapon == -1)
		{
			continue;
		}
		WeaponKey(client, weapon, key, sizeof(key));
		int now = Ammo(client, weapon);
		if (!g_fresh.GetValue(key, least) || now < least)
		{
			g_fresh.SetValue(key, now);
		}
	}
	return Plugin_Stop;
}

void WeaponKey(int client, int weapon, char[] key, int maxlen)
{
	FormatEx(key, maxlen, "%d:%d", TF2_GetPlayerClass(client), GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex"));
}

/** Their full health, with what their weapons add. */
int FullHealth(int client)
{
	return GetEntProp(GetPlayerResourceEntity(), Prop_Send, "m_iMaxHealth", _, client);
}

bool HasMedic(int team)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Plays(client) && GetClientTeam(client) == team && TF2_GetPlayerClass(client) == TFClass_Medic)
		{
			return true;
		}
	}
	return false;
}

/**
 * Full health, x1000 attributes and ammo are those of the first round, for each class and weapon, and everybody has their
 * full health. Only a Medic gives more. A scramble gives new weapons: their ammo is that of a player who just came in.
 */
public Action Timer_Settled(Handle timer, int round)
{
	if (round != g_iRound)
	{
		return Plugin_Stop;
	}
	static int scrambles;
	bool first = round == 1, scrambled = g_iScrambles != scrambles;
	scrambles = g_iScrambles;
	int players, weapons, boosted, health, stats, ammo;
	char key[24];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Plays(client) || !IsPlayerAlive(client))
		{
			continue;
		}
		players++;
		int class = view_as<int>(TF2_GetPlayerClass(client)), now = GetClientHealth(client), full = FullHealth(client), was;
		IntToString(class, key, sizeof(key));
		if (!g_health.GetValue(key, was))
		{
			was = full;
			g_health.SetValue(key, full);
		}
		if (full != was || now < full || (now > full && !HasMedic(GetClientTeam(client))))
		{
			health++;
			LogMessage("SCR health of %N, class %d: %d of %d, first round of %d", client, class, now, full, was);
		}
		for (int slot = 0; slot < 3; slot++)
		{
			int weapon = GetPlayerWeaponSlot(client, slot), had[2], has[2], fresh, list[MAX_ATTRIBUTES];
			if (weapon == -1)
			{
				continue;
			}
			WeaponKey(client, weapon, key, sizeof(key));
			has[0] = TF2Attrib_ListDefIndices(weapon, list);
			has[1] = Ammo(client, weapon);
			boosted += has[0] > 0 ? 1 : 0;
			if (first)
			{
				g_weapons.SetArray(key, has, sizeof(has));
				LogMessage("SCR ammo of %s: %d in the first round, %d when they came in", key, has[1], g_fresh.GetValue(key, fresh) ? fresh : -1);
			}
			else if (g_weapons.GetArray(key, had, sizeof(had)))
			{
				weapons++;
				stats += has[0] != had[0] ? 1 : 0;
				int least = scrambled && g_fresh.GetValue(key, fresh) && fresh < had[1] ? fresh : had[1];
				ammo += has[1] < least / 2 ? 1 : 0; // a shot or two may be gone already
				if (has[0] != had[0] || has[1] < had[1] / 2)
				{
					LogMessage("SCR weapon %s of %N: attributes %d, first round %d; ammo %d, first round %d, when they came in %d", key, client, has[0], had[0], has[1], had[1],
						g_fresh.GetValue(key, fresh) ? fresh : -1);
				}
			}
		}
	}
	Verdict(players >= 20 && health == 0, "round %d: everybody has their full health, that of the first round (%d players, %d wrong)", round, players, health);
	if (first)
	{
		Verdict(players >= 20 && boosted >= players, "round 1: the x1000 stats are on (%d players, %d weapons with stats)", players, boosted);
		return Plugin_Stop;
	}
	Verdict(weapons >= 40 && stats == 0, "round %d: x1000 stats as in the first round (%d weapons, %d wrong)", round, weapons, stats);
	Verdict(weapons >= 40 && ammo == 0, "round %d: ammo as in the first round (%d weapons, %d wrong)", round, weapons, ammo);
	return Plugin_Stop;
}

/** In the clip and beside it. */
int Ammo(int client, int weapon)
{
	int clip = GetEntProp(weapon, Prop_Send, "m_iClip1"), type = GetEntProp(weapon, Prop_Send, "m_iPrimaryAmmoType");
	return (clip > 0 ? clip : 0) + (type >= 0 ? GetEntProp(client, Prop_Send, "m_iAmmo", _, type) : 0);
}
