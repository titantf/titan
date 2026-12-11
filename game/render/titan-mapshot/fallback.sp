// titan-mapshot: views for maps without cameras (SPEC section 3): each team's
// spawn room, looking the way its spawn points face (out of the room), and
// the main objective seen from each team's side. The main objective is the
// control point, flag, capture zone or payload cart nearest to the middle of
// the two spawn rooms.

#define FALLBACK_EYE        64.0
#define FALLBACK_PITCH      5.0
#define FALLBACK_BACK       640.0
#define FALLBACK_UP         256.0
#define FALLBACK_AIM_UP     48.0
#define FALLBACK_WALL_GAP   32.0
#define FALLBACK_TEAM_RED   2
#define FALLBACK_TEAM_BLU   3

/**
 * The spawn point of `team` (0: any spawn) nearest to the middle of all its
 * spawn points, from the entity lump. A spawn point is always a valid place
 * to stand; the middle of a room may be inside a pillar.
 */
bool Fallback_Spawn(int team, float pos[3], float ang[3])
{
	ArrayList points = new ArrayList(6);
	float centre[3];
	char text[16];
	int count = EntityLump.Length();
	for (int i = 0; i < count; i++)
	{
		EntityLumpEntry entry = EntityLump.Get(i);
		float origin[3], angles[3];
		bool spawn = Lump_IsClass(entry, "info_player_teamspawn")
			|| (team == 0 && Lump_IsClass(entry, "info_player_start"));
		bool teamOk = team == 0
			|| (Lump_Value(entry, "TeamNum", text, sizeof(text)) && StringToInt(text) == team);
		if (spawn && teamOk && Lump_Vector(entry, "origin", origin))
		{
			Lump_Vector(entry, "angles", angles);
			float point[6];
			for (int k = 0; k < 3; k++)
			{
				point[k] = origin[k];
				point[k + 3] = angles[k];
				centre[k] += origin[k];
			}
			points.PushArray(point);
		}
		delete entry;
	}
	int found = points.Length;
	if (found > 0)
	{
		ScaleVector(centre, 1.0 / float(found));
		float best = -1.0;
		for (int i = 0; i < found; i++)
		{
			float point[6];
			points.GetArray(i, point);
			float origin[3];
			for (int k = 0; k < 3; k++)
			{
				origin[k] = point[k];
			}
			float distance = GetVectorDistance(origin, centre, true);
			if (best < 0.0 || distance < best)
			{
				best = distance;
				for (int k = 0; k < 3; k++)
				{
					pos[k] = point[k];
					ang[k] = point[k + 3];
				}
			}
		}
	}
	delete points;
	return found > 0;
}

/** The payload cart a team_train_watcher drives (a live entity), or -1. */
int Fallback_Cart()
{
	int watcher = -1;
	char train[64], name[64];
	while ((watcher = FindEntityByClassname(watcher, "team_train_watcher")) != -1)
	{
		GetEntPropString(watcher, Prop_Data, "m_iszTrain", train, sizeof(train));
		if (train[0] == '\0')
		{
			continue;
		}
		int cart = -1;
		while ((cart = FindEntityByClassname(cart, "func_tracktrain")) != -1)
		{
			GetEntPropString(cart, Prop_Data, "m_iName", name, sizeof(name));
			if (StrEqual(name, train, false))
			{
				return cart;
			}
		}
	}
	return -1;
}

/** Keeps `entity` in `pos` when it is nearer to `middle` (ground plan) than `best`. */
void Fallback_Consider(int entity, const float middle[3], float pos[3], float &best)
{
	float centre[3];
	Area_EntityCentre(entity, centre);
	float dx = centre[0] - middle[0];
	float dy = centre[1] - middle[1];
	float distance = dx * dx + dy * dy;
	if (best < 0.0 || distance < best)
	{
		best = distance;
		Mapshot_CopyVector(centre, pos);
	}
}

/** The objective nearest (on the ground plan) to `middle`; false when the map has none. */
bool Fallback_Objective(const float middle[3], float pos[3])
{
	static const char classes[][] = { "team_control_point", "item_teamflag", "func_capturezone" };
	float best = -1.0;
	for (int c = 0; c < sizeof(classes); c++)
	{
		int entity = -1;
		while ((entity = FindEntityByClassname(entity, classes[c])) != -1)
		{
			Fallback_Consider(entity, middle, pos, best);
		}
	}
	// The payload cart is not found by class alone: maps also use
	// func_tracktrain for lifts and moving props.
	int cart = Fallback_Cart();
	if (cart != -1)
	{
		Fallback_Consider(cart, middle, pos, best);
	}
	return best >= 0.0;
}

/**
 * A camera behind and above `target` on the side of `side` (a spawn), pulled
 * in front of any wall between them, looking at the target.
 */
void Fallback_Overlook(const float target[3], const float side[3], MapView view)
{
	float aim[3];
	Mapshot_CopyVector(target, aim);
	aim[2] += FALLBACK_AIM_UP;
	float dir[3];
	dir[0] = side[0] - target[0];
	dir[1] = side[1] - target[1];
	if (dir[0] == 0.0 && dir[1] == 0.0)
	{
		dir[0] = 1.0;
	}
	NormalizeVector(dir, dir);
	float want[3];
	want[0] = aim[0] + dir[0] * FALLBACK_BACK;
	want[1] = aim[1] + dir[1] * FALLBACK_BACK;
	want[2] = aim[2] + FALLBACK_UP;
	TR_TraceRay(aim, want, MASK_SOLID, RayType_EndPoint);
	if (TR_DidHit())
	{
		float hit[3], back[3];
		TR_GetEndPosition(hit);
		MakeVectorFromPoints(want, aim, back);
		NormalizeVector(back, back);
		ScaleVector(back, FALLBACK_WALL_GAP);
		AddVectors(hit, back, want);
	}
	Mapshot_CopyVector(want, view.pos);
	float look[3];
	MakeVectorFromPoints(want, aim, look);
	GetVectorAngles(look, view.ang);
	view.fov = VIEWS_DEFAULT_FOV;
}

/** A spawn room view from a spawn point: eye height, its yaw, level pitch. */
void Fallback_SpawnView(const float pos[3], const float ang[3], const char[] name, ArrayList views)
{
	MapView view;
	Mapshot_CopyVector(pos, view.pos);
	view.pos[2] += FALLBACK_EYE;
	view.ang[0] = FALLBACK_PITCH;
	view.ang[1] = ang[1];
	view.fov = VIEWS_DEFAULT_FOV;
	strcopy(view.name, sizeof(view.name), name);
	views.PushArray(view);
}

/** Up to 4 fallback views; returns how many were added. */
int Fallback_Collect(ArrayList views)
{
	int before = views.Length;
	float spawns[2][3];
	bool hasSpawn[2];
	int teams[2] = { FALLBACK_TEAM_RED, FALLBACK_TEAM_BLU };
	static const char names[2][] = { "RED spawn", "BLU spawn" };
	for (int t = 0; t < 2; t++)
	{
		float ang[3];
		hasSpawn[t] = Fallback_Spawn(teams[t], spawns[t], ang);
		if (hasSpawn[t])
		{
			Fallback_SpawnView(spawns[t], ang, names[t], views);
		}
	}
	if (!hasSpawn[0] && !hasSpawn[1])
	{
		// Maps without teams (trade, jump, surf): one spawn of any kind.
		float ang[3];
		hasSpawn[0] = Fallback_Spawn(0, spawns[0], ang);
		if (hasSpawn[0])
		{
			Fallback_SpawnView(spawns[0], ang, "Spawn", views);
		}
	}
	float middle[3];
	for (int k = 0; k < 3; k++)
	{
		if (hasSpawn[0] && hasSpawn[1])
		{
			middle[k] = (spawns[0][k] + spawns[1][k]) * 0.5;
		}
		else
		{
			middle[k] = hasSpawn[0] ? spawns[0][k] : spawns[1][k];
		}
	}
	float objective[3];
	if (Fallback_Objective(middle, objective))
	{
		static const char sides[2][] = { "Objective from the RED side", "Objective from the BLU side" };
		for (int t = 0; t < 2; t++)
		{
			float side[3];
			Mapshot_CopyVector(objective, side);
			if (hasSpawn[t])
			{
				Mapshot_CopyVector(spawns[t], side);
			}
			else
			{
				// No spawn of this team: look along the world X axis instead.
				side[0] += t == 0 ? FALLBACK_BACK : -FALLBACK_BACK;
			}
			MapView view;
			Fallback_Overlook(objective, side, view);
			strcopy(view.name, sizeof(view.name), sides[t]);
			views.PushArray(view);
		}
	}
	return views.Length - before;
}
