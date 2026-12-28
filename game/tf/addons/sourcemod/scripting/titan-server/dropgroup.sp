// titan-server: what was going on when several games went silent together (#1453)? dropwatch.sp calls this only when a
// player goes silent. With the third one within DROPGROUP_WINDOW seconds the scene is noted, and a moment later, when
// the rest of the group is silent too, one line is written for the whole group (cut in parts here):
//
//   [Drop] group: map=<map> wave=1/7:waiting players=5 robots=0 entities=422 stickybombs=35 rockets=0 projectiles=2
//     particles=14 active=9 piles=2 dropped=4: engineer item=4 at=-1200,300,50 pile=420x33; medic item=411 ...;
//     stayed=1: demoman item=20 at=-900,250,50 pile=60x33;
//
// It holds no names and no Steam ids. wave = running, waiting (before a wave or after a lost one), or none outside MvM.
// entities counts what the players' games can know of, like edicts= in the line per player. rockets also counts those
// of sentry guns, projectiles is every other tf_projectile_*. particles = info_particle_system, active = switched on.
// item = the item number of the weapon in the hands, at = rounded to 50 units, pile = the distance to the middle of the
// nearest pile of stickybombs x how many lie in it, "-" without any. silent-before = players whose game was already
// silent long before the group. "+2" at the end of a list = players who did not fit in the line.

/** Seconds between the scene and the line: the last games of a group go silent a tick or two later. */
#define DROPGROUP_SETTLE 3.0
/** LogMessage cuts a line at 1023 characters. */
#define DROPGROUP_LINE 1000
#define DROPGROUP_PLAYER 80

enum DropGroupPart
{
	DropGroup_Absent,
	DropGroup_Dropped,
	DropGroup_Stayed,
	DropGroup_Before
}

static float s_fGroupNoted;        // see DropGroup_Step
static float s_fGroupWrite;        // when the line is written, 0 = no line waits
static char s_sGroupScene[384];
static char s_sGroupPlayer[MAXPLAYERS + 1][DROPGROUP_PLAYER];
static DropGroupPart s_iGroupPart[MAXPLAYERS + 1];

/** Somebody went silent, with the last packet at `newest`. `silent` is by client, 0 = answers. */
void DropGroup_OnSilent(const float[] silent, float newest, float now)
{
	DropGroupStep step = DropGroup_Step(silent, MaxClients + 1, newest, s_fGroupNoted);
	if (step == DropGroup_New)
	{
		DropGroup_Note(silent);
		s_fGroupWrite = now + DROPGROUP_SETTLE;
	}
	if (step == DropGroup_None || s_fGroupWrite == 0.0)
	{
		return;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (s_iGroupPart[client] != DropGroup_Absent && DropGroup_Has(silent[client], newest))
		{
			s_iGroupPart[client] = DropGroup_Dropped;
		}
	}
}

/** Each tick of dropwatch.sp: writes the line that waits. */
void DropGroup_Tick(float now)
{
	if (s_fGroupWrite == 0.0 || now < s_fGroupWrite)
	{
		return;
	}
	s_fGroupWrite = 0.0;
	char line[DROPGROUP_LINE];
	strcopy(line, sizeof(line), s_sGroupScene);
	DropGroup_List(line, sizeof(line), "dropped", DropGroup_Dropped);
	DropGroup_List(line, sizeof(line), "stayed", DropGroup_Stayed);
	DropGroup_List(line, sizeof(line), "silent-before", DropGroup_Before);
	LogMessage("[Drop] group: %s", line);
}

static void DropGroup_List(char[] line, int maxlen, const char[] title, DropGroupPart part)
{
	int count = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		count += s_iGroupPart[client] == part ? 1 : 0;
	}
	if (count == 0 && part == DropGroup_Before)
	{
		return;
	}
	char text[DROPGROUP_PLAYER + 4];
	FormatEx(text, sizeof(text), " %s=%d:", title, count);
	DropGroup_Append(line, maxlen, text);
	int left = count;
	for (int client = 1; client <= MaxClients && left > 0; client++)
	{
		if (s_iGroupPart[client] != part)
		{
			continue;
		}
		FormatEx(text, sizeof(text), " %s;", s_sGroupPlayer[client]);
		if (!DropGroup_Append(line, maxlen, text, 60)) // room for the titles and "+n" of all three lists
		{
			break;
		}
		left--;
	}
	if (left > 0)
	{
		FormatEx(text, sizeof(text), " +%d", left);
		DropGroup_Append(line, maxlen, text);
	}
}

/** Notes the map, the wave, the entities and every player as they are now. */
static void DropGroup_Note(const float[] silent)
{
	int entities, stickies, rockets, others, particles, active, players, robots, piles;
	float pile[DROPGROUP_PILES][3], at[3];
	int size[DROPGROUP_PILES];
	char classname[64];
	int maxEntities = GetMaxEntities();
	for (int entity = MaxClients + 1; entity < maxEntities; entity++)
	{
		if (!IsValidEdict(entity) || !GetEntityClassname(entity, classname, sizeof(classname)))
		{
			continue;
		}
		entities++;
		if (StrEqual(classname, "info_particle_system"))
		{
			particles++;
			active += HasEntProp(entity, Prop_Send, "m_bActive") && GetEntProp(entity, Prop_Send, "m_bActive") != 0 ? 1 : 0;
		}
		else if (StrEqual(classname, "tf_projectile_pipe_remote"))
		{
			stickies++;
			if (HasEntProp(entity, Prop_Data, "m_vecAbsOrigin"))
			{
				GetEntPropVector(entity, Prop_Data, "m_vecAbsOrigin", at);
				piles = DropGroup_AddToPile(at, pile, size, piles);
			}
		}
		else if (StrEqual(classname, "tf_projectile_rocket") || StrEqual(classname, "tf_projectile_sentryrocket"))
		{
			rockets++;
		}
		else if (strncmp(classname, "tf_projectile_", 14) == 0)
		{
			others++;
		}
	}

	for (int client = 1; client <= MaxClients; client++)
	{
		s_iGroupPart[client] = DropGroup_Absent;
		if (!IsClientInGame(client))
		{
			continue;
		}
		entities++;
		if (IsFakeClient(client))
		{
			robots += IsPlayerAlive(client) ? 1 : 0;
			continue;
		}
		players++;
		s_iGroupPart[client] = silent[client] != 0.0 ? DropGroup_Before : DropGroup_Stayed;
		DropGroup_NotePlayer(client, pile, size, piles);
	}

	char map[PLATFORM_MAX_PATH], wave[32];
	Server_GetMapName(map, sizeof(map));
	DropGroup_Wave(wave, sizeof(wave));
	FormatEx(s_sGroupScene, sizeof(s_sGroupScene),
		"map=%.64s wave=%s players=%d robots=%d entities=%d stickybombs=%d rockets=%d projectiles=%d particles=%d active=%d piles=%d",
		map, wave, players, robots, entities, stickies, rockets, others, particles, active, piles);
}

static void DropGroup_NotePlayer(int client, const float pile[][3], const int[] size, int piles)
{
	char class[16];
	Titan_ClassName(TF2_GetPlayerClass(client), class, sizeof(class));
	float at[3], distance;
	GetClientAbsOrigin(client, at);
	char near[24] = "-";
	int nearest = DropGroup_NearestPile(at, pile, piles, distance);
	if (nearest != -1)
	{
		FormatEx(near, sizeof(near), "%dx%d", RoundToNearest(distance), size[nearest]);
	}
	FormatEx(s_sGroupPlayer[client], sizeof(s_sGroupPlayer[]), "%s%s item=%d at=%d,%d,%d pile=%s",
		class[0] == '\0' ? "none" : class, IsPlayerAlive(client) ? "" : " dead", Titan_GetActiveWeaponIndex(client),
		RoundToNearest(at[0] / 50.0) * 50, RoundToNearest(at[1] / 50.0) * 50, RoundToNearest(at[2] / 50.0) * 50, near);
}

/** "3/7:running", "3/7:waiting", or "none" outside MvM. */
static void DropGroup_Wave(char[] wave, int maxlen)
{
	int resource = FindEntityByClassname(-1, "tf_objective_resource");
	if (resource == -1 || !HasEntProp(resource, Prop_Send, "m_nMannVsMachineMaxWaveCount")
		|| GetEntProp(resource, Prop_Send, "m_nMannVsMachineMaxWaveCount") == 0)
	{
		strcopy(wave, maxlen, "none");
		return;
	}
	FormatEx(wave, maxlen, "%d/%d:%s", GetEntProp(resource, Prop_Send, "m_nMannVsMachineWaveCount"),
		GetEntProp(resource, Prop_Send, "m_nMannVsMachineMaxWaveCount"),
		GetEntProp(resource, Prop_Send, "m_bMannVsMachineBetweenWaves") != 0 ? "waiting" : "running");
}
