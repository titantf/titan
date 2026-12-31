// slender-maps-test.sp: what stands on the map (players, pages, exits), and putting players somewhere on it.

bool InRound(int client)
{
	return IsClientInGame(client) && IsPlayerAlive(client) && !SF2_IsClientEliminated(client) && !SF2_DidClientEscape(client);
}

int Players(int &first)
{
	int count;
	first = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!InRound(client)) continue;
		if (first == 0) first = client;
		count++;
	}
	return count;
}

bool NoPlayer(int entity, int mask)
{
	return entity == 0 || entity > MaxClients;
}

/** Only what holds a player: not other players, nor what they walk through or push away (debris, dropped weapons, balls),
 *  nor the wall of a spawn room, which lets its own team through. */
bool Holds(int entity, int mask, int team)
{
	if (entity == 0) return true;
	if (entity <= MaxClients) return false;
	int group = GetEntProp(entity, Prop_Data, "m_CollisionGroup");
	if (group == 25) return GetEntProp(entity, Prop_Data, "m_iTeamNum") != team;
	return group != 1 && group != 2 && group != 11 && group != 17;
}

/** What a player stands in, empty when there is room. */
bool Stuck(int client, char[] what, int length)
{
	float at[3], mins[3], maxs[3];
	GetClientAbsOrigin(client, at);
	GetClientMins(client, mins);
	GetClientMaxs(client, maxs);
	for (int i = 0; i < 2; i++)
	{
		mins[i] += 1.0;
		maxs[i] -= 1.0;
	}
	mins[2] += 2.0;
	maxs[2] -= 1.0;
	TR_TraceHullFilter(at, at, mins, maxs, MASK_PLAYERSOLID, Holds, GetClientTeam(client));
	if (!TR_DidHit()) return false;
	int entity = TR_GetEntityIndex();
	if (entity > 0)
	{
		char model[PLATFORM_MAX_PATH];
		GetEntPropString(entity, Prop_Data, "m_ModelName", model, sizeof(model));
		GetEntityClassname(entity, what, length);
		Format(what, length, "%s %s group %d team %d", what, model, GetEntProp(entity, Prop_Data, "m_CollisionGroup"),
			GetEntProp(entity, Prop_Data, "m_iTeamNum"));
	}
	else strcopy(what, length, "the map");
	Format(what, length, "%s at %.0f %.0f %.0f", what, at[0], at[1], at[2]);
	return true;
}

void SayStuck(const char[] where, bool escaped)
{
	char what[192], last[192];
	int stuck, count;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsClientInGame(client) || !IsPlayerAlive(client) || SF2_IsClientEliminated(client)) continue;
		if (SF2_DidClientEscape(client) != escaped) continue;
		count++;
		if (Stuck(client, what, sizeof(what)))
		{
			stuck++;
			strcopy(last, sizeof(last), what);
		}
	}
	Say("stuck %s %d of %d %s", where, stuck, count, last);
}

int FindPages(int pages[MAX_PAGES])
{
	int count, entity = -1;
	char name[32];
	while (count < MAX_PAGES && (entity = FindEntityByClassname(entity, "prop_dynamic*")) != -1)
	{
		GetEntPropString(entity, Prop_Data, "m_iName", name, sizeof(name));
		if (strncmp(name, "sf2_page_", 9, false) != 0 || !IsCharNumeric(name[9])) continue;
		pages[count++] = entity;
	}
	return count;
}

/** The exits of the map, and the middle of one that is open. */
int Exits(int &open, float middle[3])
{
	static const char kinds[][] = { "sf2_trigger_escape", "trigger_multiple" };
	int count;
	char name[64];
	float at[3], mins[3], maxs[3];
	open = 0;
	for (int k = 0; k < sizeof(kinds); k++)
	{
		int entity = -1;
		while ((entity = FindEntityByClassname(entity, kinds[k])) != -1)
		{
			if (k == 1)
			{
				GetEntPropString(entity, Prop_Data, "m_iName", name, sizeof(name));
				if (StrContains(name, "sf2_escape_trigger", false) != 0) continue;
			}
			count++;
			if (GetEntProp(entity, Prop_Data, "m_bDisabled") != 0) continue;
			open++;
			// A big trigger can have its middle outside of its own shape: every try takes the next exit.
			if (open > 1 && (open - 1) > g_Tries / 2) continue;
			GetEntPropVector(entity, Prop_Data, "m_vecAbsOrigin", at);
			GetEntPropVector(entity, Prop_Send, "m_vecMins", mins);
			GetEntPropVector(entity, Prop_Send, "m_vecMaxs", maxs);
			for (int i = 0; i < 3; i++) middle[i] = at[i] + (mins[i] + maxs[i]) * 0.5;
			middle[2] -= 36.0;
		}
	}
	return count;
}

/** Where the map puts players who escaped. */
bool EscapePoint(float at[3])
{
	char name[64];
	int entity = -1;
	while ((entity = FindEntityByClassname(entity, "info_target")) != -1)
	{
		GetEntPropString(entity, Prop_Data, "m_iName", name, sizeof(name));
		if (StrContains(name, "sf2_escape_spawnpoint", false) != 0) continue;
		GetEntPropVector(entity, Prop_Data, "m_vecAbsOrigin", at);
		return true;
	}
	return false;
}

/** Puts a player where the boss sees them, as far away as there is room, looking at it. Answers how far. */
float Lure(int client, int boss)
{
	float from[3], to[3], end[3], angles[3], best[3], most;
	GetEntPropVector(boss, Prop_Data, "m_vecAbsOrigin", from);
	from[2] += 10.0;
	for (int turn = 0; turn < 8; turn++)
	{
		float way = DegToRad(turn * 45.0);
		to[0] = from[0] + 350.0 * Cosine(way);
		to[1] = from[1] + 350.0 * Sine(way);
		to[2] = from[2];
		TR_TraceHullFilter(from, to, view_as<float>({ -24.0, -24.0, 0.0 }), view_as<float>({ 24.0, 24.0, 82.0 }), MASK_PLAYERSOLID_BRUSHONLY, NoPlayer);
		if (TR_StartSolid()) continue;
		TR_GetEndPosition(end);
		float far = GetVectorDistance(from, end);
		if (far <= most) continue;
		most = far;
		best = end;
	}
	if (most < 60.0) return 0.0;
	SubtractVectors(from, best, to);
	GetVectorAngles(to, angles);
	angles[0] = 0.0;
	TeleportEntity(client, best, angles, view_as<float>({ 0.0, 0.0, 0.0 }));
	return most;
}

/** Puts everybody at the first page, where a boss has the whole map to come from. Answers how many. */
int ToPage()
{
	int pages[MAX_PAGES], count;
	if (FindPages(pages) == 0) return 0;
	float at[3];
	GetEntPropVector(pages[0], Prop_Data, "m_vecAbsOrigin", at);
	Ground(at);
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!InRound(client)) continue;
		TeleportEntity(client, at, NULL_VECTOR, view_as<float>({ 0.0, 0.0, 0.0 }));
		count++;
	}
	return count;
}

void Ground(float at[3])
{
	// A page can lie on the floor itself: a line that begins there falls through it, 1567 units into a deadly pit on Skyhigh.
	at[2] += 8.0;
	TR_TraceRayFilter(at, view_as<float>({ 90.0, 0.0, 0.0 }), MASK_PLAYERSOLID_BRUSHONLY, RayType_Infinite, NoPlayer);
	if (TR_DidHit()) TR_GetEndPosition(at);
	at[2] += 5.0;
}
