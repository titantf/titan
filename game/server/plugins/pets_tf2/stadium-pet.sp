// pets_tf2: who holds this map's pet stadium, in both spawn rooms (titantf/titan#6994): the first pet in the stadium
// stands there with a sign, "Rex of [TAG] Guild"; while nobody holds it, only a sign says that it is free.
// - Nothing touches it: no collision, no player slot. It uses 4 edicts at most, goes while edicts are low like every
//   pet (#909), and the game takes it at the start of a round; StadiumPet_Keep puts it back.
// - Its place is at a wall of the spawn room, seen from the spawns, away from doors and lockers. It is looked for once for
//   a team, and again when the team spawns somewhere else (a later stage).
// - In MvM only for RED. None in Slender Fortress: the stadium is not asked about there.
// The log line "[pets] stadium pet: Rex stands for RED at ..." says that it works.

#define STAND_TEAMS    2
#define STAND_LOOK     5      // every how many calls of StadiumPet_Keep (3 s) the spawns are looked at
#define STAND_SPAWNS   48     // spawns of a team that are read
#define STAND_FROM     6      // and from how many of them a place is looked for
#define STAND_DIRS     8      // directions from each
#define STAND_FAR      450.0  // units to a wall
#define STAND_WALL     42.0   // units it keeps from the wall
#define STAND_CLEAR    70.0   // and from a place where players appear
#define STAND_DOOR     150.0  // and from a door or a locker
#define STAND_DOORS    32
#define STAND_SAME     16.0   // a spawn this near is the same one
#define STAND_SIGN     8.0    // size of the letters of the sign without a pet
#define STAND_SIGN_UP  64.0   // and its height
#define STAND_SIGN_LEN (2 * STADIUM_NAME + 8)

enum struct StadiumLook
{
	bool known;   // the website answered on this map, and there is a stadium
	int species;  // 0 = nobody holds it, or the server does not have the pet
	int skin;
	float size;
	bool dyed;
	int colour[3];
	char sign[STAND_SIGN_LEN];
}

static StadiumLook s_Look;
static int s_StandPet[STAND_TEAMS] = { INVALID_ENT_REFERENCE, ... };
static int s_StandSign[STAND_TEAMS] = { INVALID_ENT_REFERENCE, ... };
static bool s_StandHas[STAND_TEAMS];        // it has a place
static bool s_StandNone[STAND_TEAMS];       // there is none around these spawns
static float s_StandAt[STAND_TEAMS][3];
static float s_StandYaw[STAND_TEAMS];
static float s_StandSpawn[STAND_TEAMS][3];  // the spawn it was found from
static bool s_StandLogged[STAND_TEAMS];
static int s_StandLooks;

/** OnMapStart: the entities went with the last map. */
void StadiumPet_MapStart()
{
	StadiumLook none;
	s_Look = none;
	s_StandLooks = 0;
	for (int team = 0; team < STAND_TEAMS; team++)
	{
		s_StandPet[team] = INVALID_ENT_REFERENCE;
		s_StandSign[team] = INVALID_ENT_REFERENCE;
		s_StandHas[team] = false;
		s_StandNone[team] = false;
		s_StandLogged[team] = false;
	}
}

/** What the website said about the stadium of this map. */
void StadiumPet_Set(JSONObject stadium, const char[] holder, const char[] lead)
{
	StadiumLook now;
	now.known = true;
	if (holder[0] == '\0')
		strcopy(now.sign, sizeof(StadiumLook::sign), "Free pet stadium! Type !pets stadium");
	else
		FormatEx(now.sign, sizeof(StadiumLook::sign), "%s of %s", lead, holder);
	if (stadium.HasKey("leadPet") && !stadium.IsNull("leadPet"))
	{
		char colour[16];
		JSONObject pet = view_as<JSONObject>(stadium.Get("leadPet"));
		int species = Stray_Int(pet, "species", 0);
		if (species > 0 && PetExists(species))
		{
			now.species = species;
			now.skin = Stray_Int(pet, "skin", 0);
			if (now.skin < 0 || now.skin > 255)
				now.skin = g_Pet[species].skin;
			now.size = Item_Size(Stray_Int(pet, "size", 100), g_Pet[species].sizeMin, g_Pet[species].sizeMax);
			Stray_Text(pet, "colour", colour, sizeof colour);
			now.dyed = ReadColour(colour, now.colour);
		}
		delete pet;
	}
	if (s_Look.known && StadiumPet_IsSame(now))
		return;
	StadiumPet_Remove();
	s_Look = now;
	for (int team = 0; team < STAND_TEAMS; team++)
		s_StandLogged[team] = false;
}

static bool StadiumPet_IsSame(StadiumLook now)
{
	return now.species == s_Look.species && now.skin == s_Look.skin && now.size == s_Look.size && now.dyed == s_Look.dyed
		&& (!now.dyed || (now.colour[0] == s_Look.colour[0] && now.colour[1] == s_Look.colour[1] && now.colour[2] == s_Look.colour[2]))
		&& StrEqual(now.sign, s_Look.sign);
}

static int StadiumPet_Entity(int ref)
{
	return ref == INVALID_ENT_REFERENCE ? -1 : EntRefToEntIndex(ref);
}

/** Timer_Missing: puts back what a new round took, takes it away while edicts are low. One team in a call. */
void StadiumPet_Keep()
{
	if (!s_Look.known)
		return;
	if (PetsMustGo())
	{
		StadiumPet_Remove();
		return;
	}
	s_StandLooks++;
	int team = s_StandLooks % STAND_TEAMS;
	if (g_MvM && team != 0)
		return;
	if (s_StandLooks / STAND_TEAMS % STAND_LOOK == 0)
		StadiumPet_CheckSpawn(team);
	if (!s_StandHas[team] && !s_StandNone[team])
	{
		s_StandHas[team] = StadiumPet_Find(team);
		s_StandNone[team] = !s_StandHas[team];
		if (s_StandNone[team])
			LogMessage("[pets] stadium pet: no place for %s", team == 0 ? "RED" : "BLU");
		return; // the rest at the next call: not all in one frame
	}
	if (!s_StandHas[team])
		return;
	int pet = StadiumPet_Entity(s_StandPet[team]);
	if (pet != -1 && Stand_IsDone(pet))
		Stand_Play(pet, g_Pet[s_Look.species].animIdle);
	if (StadiumPet_Entity(s_StandSign[team]) == -1 || (s_Look.species > 0 && pet == -1))
		StadiumPet_Put(team);
}

static void StadiumPet_Put(int team)
{
	StadiumPet_Take(team); // one of the two may still be there
	float pos[3];
	int pet = -1;
	pos = s_StandAt[team];
	if (s_Look.species > 0)
	{
		pet = NewPet(s_Look.species, "prop_dynamic_override", pos);
		if (pet == -1)
			return;
		s_StandPet[team] = EntIndexToEntRef(pet);
		DispatchKeyValue(pet, "targetname", "tf2_pet_stadium");
		Stand_Look(pet, s_Look.species, s_Look.skin, s_Look.size, s_Look.dyed, s_Look.colour);
		float feet[3];
		Stand_Place(pet, s_Look.species, pos, s_StandYaw[team], s_Look.size, feet);
		pos = feet;
	}
	float top = s_Look.species > 0 ? Space_PetTop(s_Look.species) : 0.0;
	pos[2] += s_Look.species > 0 ? Title_High(top, s_Look.size) : STAND_SIGN_UP;
	int colour[4] = { 255, 255, 255, 255 };
	if (s_Look.species == 0)
		colour = { 120, 230, 120, 255 };
	int sign = Titan_CreateWorldTextAt(pos, s_Look.sign, s_Look.species > 0 ? Title_Text(top, s_Look.size) : STAND_SIGN, colour);
	if (sign == 0)
		return;
	UsedEdict();
	s_StandSign[team] = EntIndexToEntRef(sign);
	if (pet != -1 && g_Pet[s_Look.species].lift < 0.0) // its light comes from above the floor
		SetEntPropEnt(pet, Prop_Send, "m_hLightingOrigin", sign);
	if (s_StandLogged[team])
		return;
	s_StandLogged[team] = true;
	LogMessage("[pets] stadium pet: \"%s\" stands for %s at %.0f %.0f %.0f (pet %d), %d edicts free", s_Look.sign,
		team == 0 ? "RED" : "BLU", s_StandAt[team][0], s_StandAt[team][1], s_StandAt[team][2], s_Look.species, FreeEdicts());
}

static void StadiumPet_Take(int team)
{
	int pet = StadiumPet_Entity(s_StandPet[team]), sign = StadiumPet_Entity(s_StandSign[team]);
	if (pet > MaxClients)
		RemoveEntity(pet);
	if (sign > MaxClients)
		RemoveEntity(sign);
	s_StandPet[team] = INVALID_ENT_REFERENCE;
	s_StandSign[team] = INVALID_ENT_REFERENCE;
}

/** Takes both off the map; also OnPluginEnd. */
void StadiumPet_Remove()
{
	for (int team = 0; team < STAND_TEAMS; team++)
		StadiumPet_Take(team);
}

// ---- where it stands -------------------------------------------------------------------

/** The places where a team appears now. */
static int StadiumPet_Spawns(int team, float spawns[STAND_SPAWNS][3])
{
	int count = 0, ent = -1;
	while (count < STAND_SPAWNS && (ent = FindEntityByClassname(ent, "info_player_teamspawn")) != -1)
	{
		if (GetEntProp(ent, Prop_Send, "m_iTeamNum") == team + 2 && !TitanSpots_IsDisabled(ent))
			GetEntPropVector(ent, Prop_Data, "m_vecAbsOrigin", spawns[count++]);
	}
	return count;
}

/** The team appears somewhere else by now: a new place is looked for. */
static void StadiumPet_CheckSpawn(int team)
{
	if (!s_StandHas[team] && !s_StandNone[team])
		return;
	float spawns[STAND_SPAWNS][3];
	int count = StadiumPet_Spawns(team, spawns);
	if (count == 0) // between two rounds
		return;
	for (int i = 0; i < count; i++)
	{
		if (GetVectorDistance(spawns[i], s_StandSpawn[team]) <= STAND_SAME)
			return;
	}
	StadiumPet_Take(team);
	s_StandHas[team] = false;
	s_StandNone[team] = false;
}

/** Doors and lockers: players walk there. */
static int StadiumPet_Doors(float doors[STAND_DOORS][3], const float near[3])
{
	static const char classes[][] = { "func_door", "func_door_rotating", "func_regenerate", "func_respawnroomvisualizer", "prop_door_rotating" };
	int count = 0;
	float at[3];
	for (int i = 0; i < sizeof classes; i++)
	{
		int ent = -1;
		while (count < STAND_DOORS && (ent = FindEntityByClassname(ent, classes[i])) != -1)
		{
			TitanSpots_EntCenter(ent, at);
			if (GetVectorDistance(at, near) < 3.0 * STAND_FAR)
				doors[count++] = at;
		}
	}
	return count;
}

/** Looks from a few spawns in every direction for a wall; the place that the most spawns see wins, then the one with the most room. */
static bool StadiumPet_Find(int team)
{
	float spawns[STAND_SPAWNS][3], doors[STAND_DOORS][3];
	int count = StadiumPet_Spawns(team, spawns);
	if (count == 0)
		return false;
	s_StandSpawn[team] = spawns[0];
	int doorCount = StadiumPet_Doors(doors, spawns[0]);
	int from = count < STAND_FROM ? count : STAND_FROM;
	float best = 0.0, eyes[3], ang[3], ahead[3], hit[3], at[3];
	for (int i = 0; i < from; i++)
	{
		int spawn = i * count / from;
		eyes = spawns[spawn];
		eyes[2] += 48.0;
		for (int turn = 0; turn < STAND_DIRS; turn++)
		{
			ang[1] = float(turn) * (360.0 / float(STAND_DIRS));
			GetAngleVectors(ang, ahead, NULL_VECTOR, NULL_VECTOR);
			for (int k = 0; k < 3; k++)
				hit[k] = eyes[k] + ahead[k] * STAND_FAR;
			TR_TraceRayFilter(eyes, hit, MASK_PLAYERSOLID, RayType_EndPoint, TitanSpots_TraceWorld);
			if (!TR_DidHit() || TR_StartSolid())
				continue;
			TR_GetEndPosition(hit);
			for (int k = 0; k < 3; k++)
				hit[k] -= ahead[k] * STAND_WALL;
			if (!StadiumPet_Fits(hit, spawns[spawn][2], at))
				continue;
			float yaw, score = StadiumPet_Score(at, spawns, count, doors, doorCount, yaw);
			if (score <= best)
				continue;
			best = score;
			s_StandAt[team] = at;
			s_StandYaw[team] = yaw;
			s_StandSpawn[team] = spawns[spawn];
		}
	}
	return best > 0.0;
}

/** There is a floor at the height of the spawn, and nothing in the way; `at` is the floor. */
static bool StadiumPet_Fits(const float pos[3], float height, float at[3])
{
	static const float mins[3] = { -20.0, -20.0, 0.0 }, maxs[3] = { 20.0, 20.0, 72.0 };
	if (!TitanSpots_Ground(pos, at) || FloatAbs(at[2] - height) > 40.0)
		return false;
	float up[3];
	up = at;
	up[2] += 4.0;
	TR_TraceHullFilter(up, up, mins, maxs, MASK_PLAYERSOLID, TitanSpots_TraceWorld);
	return !TR_DidHit() && !TR_StartSolid() && !TR_PointOutsideWorld(up) && !(TR_GetPointContents(up) & MASK_WATER);
}

/** 0 = too near a spawn, a door or a locker. `yaw`: to the middle of the spawns that see it. */
static float StadiumPet_Score(const float at[3], const float spawns[STAND_SPAWNS][3], int count, const float doors[STAND_DOORS][3],
	int doorCount, float &yaw)
{
	float room = STAND_FAR, away;
	for (int i = 0; i < count; i++)
	{
		away = GetVectorDistance(at, spawns[i]);
		if (away < STAND_CLEAR)
			return 0.0;
		if (away < room)
			room = away;
	}
	for (int i = 0; i < doorCount; i++)
	{
		away = GetVectorDistance(at, doors[i]);
		if (away < STAND_DOOR)
			return 0.0;
		if (away < room)
			room = away;
	}
	float eyes[3], from[3], middle[3];
	eyes = at;
	eyes[2] += 48.0;
	int seen = 0, step = count / STAND_FROM + 1;
	for (int i = 0; i < count; i += step)
	{
		from = spawns[i];
		from[2] += 48.0;
		TR_TraceRayFilter(eyes, from, MASK_SOLID, RayType_EndPoint, TitanSpots_TraceWorld);
		if (TR_DidHit())
			continue;
		seen++;
		AddVectors(middle, from, middle);
	}
	if (seen == 0)
		return 0.0;
	ScaleVector(middle, 1.0 / float(seen));
	yaw = ArcTangent2(middle[1] - at[1], middle[0] - at[0]) * 57.29578;
	return float(seen) * STAND_FAR + room;
}
