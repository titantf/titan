// consumables-test.sp: the bots that play the people, and the open ground they stand on.

int Person(int number)
{
	char name[MAX_NAME_LENGTH], wanted[16];
	FormatEx(wanted, sizeof(wanted), "Person %d", number);
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && GetClientName(client, name, sizeof(name)) && StrEqual(name, wanted))
		{
			return client;
		}
	}
	return 0;
}

int NumberOf(int client)
{
	char name[MAX_NAME_LENGTH];
	return client > 0 && GetClientName(client, name, sizeof(name)) && strncmp(name, "Person ", 7) == 0 ? StringToInt(name[7]) : 0;
}

/** Somebody gave one of them another name: they get theirs back, as everything here goes by it. */
public void Event_Rename(Event event, const char[] event_name, bool silent)
{
	char old[MAX_NAME_LENGTH], now[MAX_NAME_LENGTH];
	event.GetString("oldname", old, sizeof(old));
	event.GetString("newname", now, sizeof(now));
	if (strncmp(old, "Person ", 7) != 0 || strncmp(now, "Person ", 7) == 0)
	{
		return;
	}
	LogMessage("CTEST renamed: %s is called %s", old, now);
	DataPack pack = new DataPack();
	pack.WriteCell(event.GetInt("userid"));
	pack.WriteString(old);
	RequestFrame(Frame_Rename, pack);
}

public void Frame_Rename(DataPack pack)
{
	char name[MAX_NAME_LENGTH];
	pack.Reset();
	int client = GetClientOfUserId(pack.ReadCell());
	pack.ReadString(name, sizeof(name));
	delete pack;
	if (client > 0 && IsClientInGame(client))
	{
		SetClientInfo(client, "name", name);
	}
}

public Action Command_People(int args)
{
	int found = 0;
	char names[256], name[MAX_NAME_LENGTH];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && GetClientName(client, name, sizeof(name)))
		{
			Format(names, sizeof(names), "%s [%s]", names, name);
		}
	}
	for (int i = 1; i <= PEOPLE; i++)
	{
		found += Person(i) ? 1 : 0;
	}
	LogMessage("CTEST people: %d of %d:%s", found, PEOPLE, names);
	return Plugin_Handled;
}

/** Person 1 to 5 are RED, 6 to 9 BLU. */
int TeamOf(int number)
{
	return number <= 5 ? 2 : 3;
}

/** Alive in full health on their own open spot. */
void Fresh(int number)
{
	int client = Person(number);
	if (!client)
	{
		return;
	}
	if (GetClientTeam(client) != TeamOf(number))
	{
		ChangeClientTeam(client, TeamOf(number));
	}
	TF2_RespawnPlayer(client);
	if (g_iSpots > 0)
	{
		TeleportEntity(client, g_vSpot[(number - 1) % g_iSpots], NULL_VECTOR, { 0.0, 0.0, 0.0 });
	}
}

/** Places on the ground around the health and ammo kits, and then those of the kits, with room for a giant. */
void FindSpots()
{
	static const char kits[][] = { "item_healthkit_*", "item_ammopack_*" };
	static const float reaches[] = { 300.0, 500.0, 0.0 };
	g_iSpots = 0;
	for (int reach = 0; reach < sizeof(reaches); reach++)
	{
		for (int i = 0; i < sizeof(kits); i++)
		{
			int entity = -1;
			while ((entity = FindEntityByClassname(entity, kits[i])) != -1)
			{
				float pos[3];
				GetEntPropVector(entity, Prop_Data, "m_vecAbsOrigin", pos);
				pos[2] += 20.0;
				SpotsAround(pos, reaches[reach]);
			}
		}
	}
}

static void SpotsAround(const float from[3], float reach)
{
	float mins[3] = { -24.0, -24.0, 0.0 }, maxs[3] = { 24.0, 24.0, 82.0 }, to[3], down[3];
	for (int i = 0; g_iSpots < SPOTS && i < (reach > 0.0 ? 8 : 1); i++)
	{
		to[0] = from[0] + Cosine(DegToRad(45.0 * float(i))) * reach;
		to[1] = from[1] + Sine(DegToRad(45.0 * float(i))) * reach;
		to[2] = from[2];
		TR_TraceHullFilter(from, to, mins, maxs, MASK_PLAYERSOLID, Trace_World);
		if (TR_DidHit())
		{
			continue;
		}
		down = to;
		down[2] -= 160.0;
		TR_TraceHullFilter(to, down, mins, maxs, MASK_PLAYERSOLID, Trace_World);
		if (!TR_DidHit())
		{
			continue;
		}
		TR_GetEndPosition(to);
		to[2] += 8.0;
		bool good = Room(to, 2.3);
		for (int k = 0; good && k < g_iSpots; k++)
		{
			good = GetVectorDistance(to, g_vSpot[k]) > 250.0;
		}
		if (good)
		{
			g_vSpot[g_iSpots++] = to;
		}
	}
}

bool Room(const float pos[3], float scale)
{
	float mins[3] = { -24.0, -24.0, 0.0 }, maxs[3] = { 24.0, 24.0, 82.0 };
	ScaleVector(mins, scale);
	ScaleVector(maxs, scale);
	TR_TraceHullFilter(pos, pos, mins, maxs, MASK_PLAYERSOLID, Trace_World);
	return !TR_DidHit();
}

public bool Trace_World(int entity, int mask)
{
	return entity > MaxClients || entity == 0;
}

/** Nobody but `one` and `other` is within `reach` of it. */
static bool Free(const float pos[3], int one, int other, float reach)
{
	float at[3];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (client == one || client == other || !IsClientInGame(client) || !IsPlayerAlive(client))
		{
			continue;
		}
		GetClientAbsOrigin(client, at);
		if (GetVectorDistance(at, pos) < reach)
		{
			return false;
		}
	}
	return true;
}

/** A place on the ground up to `reach` from `from` for one of them; `direction` 0 to 11. */
static bool Place(const float from[3], int direction, float reach, float to[3])
{
	float mins[3] = { -26.0, -26.0, 0.0 }, maxs[3] = { 26.0, 26.0, 84.0 }, start[3], down[3];
	float yaw = DegToRad(30.0 * float(direction));
	start = from;
	start[2] += 20.0;
	to[0] = start[0] + Cosine(yaw) * reach;
	to[1] = start[1] + Sine(yaw) * reach;
	to[2] = start[2];
	TR_TraceHullFilter(start, to, mins, maxs, MASK_PLAYERSOLID, Trace_World);
	if (TR_DidHit())
	{
		return false;
	}
	down = to;
	down[2] -= 120.0;
	TR_TraceHullFilter(to, down, mins, maxs, MASK_PLAYERSOLID, Trace_World);
	if (!TR_DidHit())
	{
		return false;
	}
	TR_GetEndPosition(to);
	return true;
}

/** How much higher than the ground a body 48 wide and 100 high has room, -1 = nowhere up to 24. */
static float Rise(const float at[3])
{
	float mins[3] = { -24.0, -24.0, 0.0 }, maxs[3] = { 24.0, 24.0, 100.0 }, from[3], to[3];
	from = at;
	from[2] += 16.0;
	to = at;
	to[2] -= 60.0;
	TR_TraceRayFilter(from, to, MASK_PLAYERSOLID, RayType_EndPoint, Trace_World);
	TR_GetEndPosition(from);
	to = from;
	for (float rise = 2.0; rise <= 26.0; rise += 1.0)
	{
		to[2] = from[2] + rise;
		TR_TraceHullFilter(to, to, mins, maxs, MASK_PLAYERSOLID, Trace_World);
		if (!TR_DidHit())
		{
			return rise;
		}
	}
	return -1.0;
}

/** `other` stands on the ground in front of `number`, who looks at their feet. Without room there, both go to another spot.
 *  `slope` = where such a body has room only some units above the ground. */
void Front(int number, int other, bool slope = false)
{
	int client = Person(number), target = Person(other);
	if (!client || !target)
	{
		return;
	}
	float from[3], to[3], eyes[3], angles[3];
	GetClientAbsOrigin(client, from);
	for (int spot = -1; spot < g_iSpots; spot++)
	{
		if (spot >= 0)
		{
			from = g_vSpot[spot];
			if (!Free(from, client, target, 250.0))
			{
				continue;
			}
		}
		for (int i = 0; i < 24; i++)
		{
			if (!Place(from, i % 12, i < 12 ? FRONT : FRONT * 0.6, to) || !Free(to, client, target, 60.0))
			{
				continue;
			}
			float rise = slope ? Rise(to) : 0.0;
			if (slope && (rise < 4.0 || rise > 20.0))
			{
				continue;
			}
			if (slope)
			{
				LogMessage("CTEST slope: room for a body 48 wide only %.0f above the ground, %.0f %.0f %.0f", rise, to[0], to[1], to[2]);
			}
			if (spot >= 0)
			{
				TeleportEntity(client, from, NULL_VECTOR, { 0.0, 0.0, 0.0 });
			}
			TeleportEntity(target, to, NULL_VECTOR, { 0.0, 0.0, 0.0 });
			GetClientEyePosition(client, eyes);
			SubtractVectors(to, eyes, angles);
			GetVectorAngles(angles, angles);
			if (angles[0] > 180.0)
			{
				angles[0] -= 360.0;
			}
			TeleportEntity(client, NULL_VECTOR, angles, { 0.0, 0.0, 0.0 });
			return;
		}
	}
	if (slope)
	{
		LogMessage("CTEST slope: none found, Person %d looks at any ground", number);
		Front(number, other);
		return;
	}
	Result(false, "there is no room in front of Person %d for Person %d", number, other);
}

/** A few steps aside. */
void Shift(int number)
{
	int client = Person(number);
	float from[3], to[3];
	if (client)
	{
		GetClientAbsOrigin(client, from);
		for (int i = 0; i < 12; i++)
		{
			if (Place(from, i, 110.0, to) && Free(to, client, 0, 60.0))
			{
				TeleportEntity(client, to, NULL_VECTOR, { 0.0, 0.0, 0.0 });
				return;
			}
		}
	}
	Result(false, "there is no room next to Person %d", number);
}

/** To a free spot on flat ground of the map itself with 300 units of room above: what a Launchpad needs. */
void Open(int number)
{
	int client = Person(number);
	float mins[3] = { -26.0, -26.0, 0.0 }, maxs[3] = { 26.0, 26.0, 84.0 }, from[3], to[3], normal[3];
	for (int spot = g_iSpots - 1; client && spot >= 0; spot--)
	{
		from = g_vSpot[spot];
		to = from;
		to[2] += 310.0;
		TR_TraceHullFilter(from, to, mins, maxs, MASK_PLAYERSOLID, Trace_World);
		if (TR_DidHit() || !Free(from, client, 0, 250.0))
		{
			continue;
		}
		to = from;
		to[2] -= 60.0;
		TR_TraceRayFilter(from, to, MASK_PLAYERSOLID, RayType_EndPoint, Trace_World);
		if (!TR_DidHit() || TR_GetEntityIndex() != 0)
		{
			continue;
		}
		TR_GetPlaneNormal(INVALID_HANDLE, normal);
		if (normal[2] >= 0.95)
		{
			TeleportEntity(client, from, NULL_VECTOR, { 0.0, 0.0, 0.0 });
			return;
		}
	}
	Result(false, "there is no open flat spot for Person %d", number);
}
