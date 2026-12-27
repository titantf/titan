// consumables-test.sp: the looks at the game that show whether the effect of an item is on.

int Entities(const char[] probe)
{
	int count = 0, entity = -1;
	if (strncmp(probe, "ent:", 4) == 0)
	{
		while ((entity = FindEntityByClassname(entity, probe[4])) != -1)
		{
			count++;
		}
	}
	else if (strncmp(probe, "name:", 5) == 0)
	{
		char name[64];
		while ((entity = FindEntityByClassname(entity, "*")) != -1)
		{
			if (HasEntProp(entity, Prop_Data, "m_iName") && GetEntPropString(entity, Prop_Data, "m_iName", name, sizeof(name)) && StrEqual(name, probe[5]))
			{
				count++;
			}
		}
	}
	return count;
}

bool Near(int client, const char[] prop, const char[] wanted)
{
	return FloatAbs(GetEntPropFloat(client, Prop_Send, prop) - StringToFloat(wanted)) < 0.1;
}

bool Probe(int number, const char[] probe, int before, const float where[3], int cash)
{
	if (probe[0] == '-')
	{
		return false;
	}
	if (strncmp(probe, "ent:", 4) == 0 || strncmp(probe, "name:", 5) == 0)
	{
		return Entities(probe) > before;
	}
	if (strncmp(probe, "nextmap:", 8) == 0)
	{
		char map[PLATFORM_MAX_PATH];
		return GetNextMap(map, sizeof(map)) && StrEqual(map, probe[8]);
	}
	int client = Person(number);
	if (!client)
	{
		return false;
	}
	char word[2][24];
	ExplodeString(probe, ":", word, sizeof(word), sizeof(word[]));
	if (StrEqual(word[0], "cond"))
	{
		return TF2_IsPlayerInCondition(client, Condition(word[1]));
	}
	if (StrEqual(word[0], "alive") || StrEqual(word[0], "dead"))
	{
		return IsPlayerAlive(client) == (word[0][0] == 'a');
	}
	if (StrEqual(word[0], "gravity"))
	{
		float gravity = GetEntityGravity(client);
		return gravity > 0.0 && gravity < 0.9;
	}
	if (StrEqual(word[0], "scale"))
	{
		return Near(client, "m_flModelScale", word[1]);
	}
	if (StrEqual(word[0], "head"))
	{
		return Near(client, "m_flHeadScale", word[1]);
	}
	if (StrEqual(word[0], "hands"))
	{
		return Near(client, "m_flHandScale", word[1]);
	}
	if (StrEqual(word[0], "torso"))
	{
		return Near(client, "m_flTorsoScale", word[1]);
	}
	if (StrEqual(word[0], "class"))
	{
		return view_as<int>(TF2_GetPlayerClass(client)) == StringToInt(word[1]);
	}
	if (StrEqual(word[0], "hurt")) // lost this much at least
	{
		return IsPlayerAlive(client) && GetClientHealth(client) <= GetEntProp(client, Prop_Data, "m_iMaxHealth") - StringToInt(word[1]);
	}
	if (StrEqual(word[0], "free")) // stuck in nothing
	{
		return Free(client);
	}
	if (StrEqual(word[0], "cash"))
	{
		return GetEntProp(client, Prop_Send, "m_nCurrency") > cash;
	}
	if (StrEqual(word[0], "away"))
	{
		float pos[3];
		GetClientAbsOrigin(client, pos);
		return GetVectorDistance(pos, where) > 60.0;
	}
	Result(false, "a probe the test does not know: %s", probe);
	return false;
}

/** Their own hull, a bit smaller, touches nothing of the map. */
bool Free(int client)
{
	float pos[3], mins[3], maxs[3];
	GetClientAbsOrigin(client, pos);
	GetClientMins(client, mins);
	GetClientMaxs(client, maxs);
	pos[2] += 1.0;
	for (int i = 0; i < 2; i++)
	{
		mins[i] += 1.0;
		maxs[i] -= 1.0;
	}
	maxs[2] -= 2.0;
	TR_TraceHullFilter(pos, pos, mins, maxs, MASK_PLAYERSOLID, Trace_Map);
	if (TR_DidHit())
	{
		LogMessage("CTEST differs, client %d stands in entity %d, %.0f wide", client, TR_GetEntityIndex(), maxs[0] - mins[0]);
	}
	return !TR_DidHit();
}

public bool Trace_Map(int entity, int contentsMask)
{
	return entity == 0 || entity > MaxClients && GetEntProp(entity, Prop_Data, "m_CollisionGroup") == 0;
}

/** How somebody is, for the text of a wrong check. */
void Look(int number, const float where[3], char[] out, int maxlen)
{
	int client = Person(number);
	if (!client)
	{
		strcopy(out, maxlen, " (not here)");
		return;
	}
	float pos[3];
	GetClientAbsOrigin(client, pos);
	FormatEx(out, maxlen, " (alive %d, health %d, gravity %.2f, scale %.2f, %.0f units away)", IsPlayerAlive(client), GetClientHealth(client),
		GetEntityGravity(client), GetEntPropFloat(client, Prop_Send, "m_flModelScale"), GetVectorDistance(pos, where));
}

TFCond Condition(const char[] name)
{
	static const char names[][] = { "heal", "speed", "giant", "stealth", "crits", "stun", "swim", "taunt" };
	static const TFCond conditions[] = { TFCond_InHealRadius, TFCond_HalloweenSpeedBoost, TFCond_HalloweenGiant, TFCond_Stealthed,
		TFCond_CritCanteen, TFCond_Dazed, TFCond_SwimmingNoEffects, TFCond_Taunting };
	for (int i = 0; i < sizeof(names); i++)
	{
		if (StrEqual(names[i], name))
		{
			return conditions[i];
		}
	}
	ThrowError("no condition %s", name);
	return TFCond_Taunting;
}

/** Only noted, for a check that went wrong. */
public void Event_Hurt(Event event, const char[] event_name, bool silent)
{
	int victim = NumberOf(GetClientOfUserId(event.GetInt("userid")));
	if (victim > 0)
	{
		LogMessage("CTEST hurt %.1f: Person %d by Person %d, %d, %d left", GetEngineTime() - g_flBase, victim,
			NumberOf(GetClientOfUserId(event.GetInt("attacker"))), event.GetInt("damageamount"), event.GetInt("health"));
	}
}

/** Who has more health than their class, and what is on them then: only noted. */
void NoteHealth()
{
	static bool above[PEOPLE + 1];
	for (int i = 1; i <= PEOPLE; i++)
	{
		int client = Person(i);
		bool now = client && IsPlayerAlive(client) && GetClientHealth(client) > GetEntProp(client, Prop_Data, "m_iMaxHealth");
		if (now && !above[i])
		{
			char on[128];
			for (int cond = 0; cond < 130; cond++)
			{
				if (TF2_IsPlayerInCondition(client, view_as<TFCond>(cond)))
				{
					Format(on, sizeof(on), "%s %d", on, cond);
				}
			}
			LogMessage("CTEST above %.1f: Person %d has %d of %d, conditions%s", GetEngineTime() - g_flBase, i, GetClientHealth(client),
				GetEntProp(client, Prop_Data, "m_iMaxHealth"), on);
		}
		above[i] = now;
	}
}
