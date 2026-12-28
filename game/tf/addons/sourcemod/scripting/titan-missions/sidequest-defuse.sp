// titan-missions: "defuse the bomb" (#1180, Renown's second batch,
// renowntf/renown#281 item 1). TF2's MvM bomb is planted at a free nav spot
// (never a spawn room or an objective) with the zone ring and a marker. The
// quest team fills the defuse bar by standing in the zone; an enemy in it
// pauses the bar, an empty zone lets it slip back (sidequest-defuse-rules.sp).
// When the clock runs out the bomb goes off: an explosion and its sound, no
// damage. PvP: the enemy team is told to guard it. MvM: the defenders defuse,
// and the bomb lies next to a living robot (the robot planted it).
// PvP race (#1274): one bomb, and each team keeps its own defuse bar; the
// other team in the zone pauses it. The first team to finish wins.

#include <titan/common/particle>

#define SQ_DEFUSE_MODEL "models/props_td/atom_bomb.mdl"
#define SQ_DEFUSE_SOUND_BOOM "mvm/mvm_bomb_explode.wav"
#define SQ_DEFUSE_SOUND_BEEP "buttons/blip1.wav"
#define SQ_DEFUSE_BLAST "ExplosionCore_buildings"
#define SQ_DEFUSE_FLASH "ExplosionCore_MidAir"
#define SQ_DEFUSE_SAMPLES 10 // spots compared for the one nearest a robot

static int s_iSqDefuseBomb = INVALID_ENT_REFERENCE;
static bool s_bSqDefuseTold; // the enemy team heard about the bomb
static int s_iSqDefuseTick;
static float s_flSqDefuseHeld[4]; // race: each team's defuse, in seconds

void SideQuestDefuse_Init()
{
}

void SideQuestDefuse_OnMapStart()
{
	PrecacheModel(SQ_DEFUSE_MODEL, true);
	PrecacheSound(SQ_DEFUSE_SOUND_BOOM, true);
	PrecacheSound(SQ_DEFUSE_SOUND_BEEP, true);
	Titan_PrecacheParticle(SQ_DEFUSE_BLAST);
	Titan_PrecacheParticle(SQ_DEFUSE_FLASH);
	s_iSqDefuseBomb = INVALID_ENT_REFERENCE;
}

/** PvP any time; MvM while a wave runs (a robot plants the bomb). */
bool SideQuestDefuse_CanStart()
{
	return (!QL_IsMvM() || SideQuestMvM_WaveRunning()) && Titan_CanSpawnEntity();
}

/** A living MvM robot against the quest team (not one of our NPCs). */
static bool SideQuestDefuse_IsRobot(int client)
{
	return IsClientInGame(client) && IsFakeClient(client) && !g_bSqBot[client] && IsPlayerAlive(client)
		&& GetClientTeam(client) == SideQuest_Enemy(g_iSqTeam);
}

/**
 * MvM: of up to SQ_DEFUSE_SAMPLES free spots, the one nearest a living robot;
 * `robot` gets that robot. False (robot 0) without robots or spots.
 */
static bool SideQuestDefuse_NearRobot(float spot[3], int &robot)
{
	robot = 0;
	TitanSpotOptions opt;
	opt.Init();
	opt.count = SQ_DEFUSE_SAMPLES;
	opt.side = TitanSpotSide_Any;
	opt.minSpacing = 256.0;
	opt.remember = false;
	float spots[SQ_DEFUSE_SAMPLES][3];
	TitanSpotSource sources[SQ_DEFUSE_SAMPLES];
	int found = TitanSpots_Find(spots, sources, opt);
	float best = -1.0;
	float pos[3];
	for (int client = 1; client <= MaxClients && found > 0; client++)
	{
		if (!SideQuestDefuse_IsRobot(client))
		{
			continue;
		}
		GetClientAbsOrigin(client, pos);
		for (int i = 0; i < found; i++)
		{
			float distance = GetVectorDistance(pos, spots[i]);
			if (best < 0.0 || distance < best)
			{
				best = distance;
				robot = client;
				spot[0] = spots[i][0];
				spot[1] = spots[i][1];
				spot[2] = spots[i][2];
			}
		}
	}
	return robot != 0;
}

/** The bomb prop at `spot`, turned at random. False when it could not be made. */
static bool SideQuestDefuse_Plant(const float spot[3])
{
	if (!Titan_CanSpawnEntity())
	{
		return false;
	}
	int bomb = CreateEntityByName("prop_dynamic_override");
	if (bomb <= MaxClients)
	{
		return false;
	}
	DispatchKeyValue(bomb, "model", SQ_DEFUSE_MODEL);
	DispatchKeyValue(bomb, "solid", "0");
	DispatchKeyValue(bomb, "targetname", "titan_sidequest_bomb");
	if (!DispatchSpawn(bomb))
	{
		RemoveEntity(bomb);
		return false;
	}
	float angles[3];
	angles[1] = GetRandomFloat(0.0, 360.0);
	TeleportEntity(bomb, spot, angles, NULL_VECTOR);
	s_iSqDefuseBomb = EntIndexToEntRef(bomb);
	return true;
}

bool SideQuestDefuse_Setup(char[] why, int maxlen)
{
	float spot[3];
	int robot = 0;
	bool mvm = QL_IsMvM();
	s_bSqDefuseTold = false;
	s_iSqDefuseTick = 0;
	if (mvm && !SideQuestMvM_WaveRunning())
	{
		strcopy(why, maxlen, "no wave is running, so no robot can plant the bomb");
		return false;
	}
	if (!(mvm && SideQuestDefuse_NearRobot(spot, robot)) && !SideQuestZone_Find(spot, 0))
	{
		strcopy(why, maxlen, "no free spot on this map");
		return false;
	}
	SideQuestZone_Set(spot);
	if (!SideQuestDefuse_Plant(spot))
	{
		strcopy(why, maxlen, "the bomb could not be placed (no free entity)");
		return false;
	}
	int humans = g_bSqRace ? (SideQuest_CountTeam(SQ_TEAM_RED) + SideQuest_CountTeam(SQ_TEAM_BLU) + 1) / 2 : SideQuest_CountTeam(g_iSqTeam);
	g_flSqGoal = SideQuest_DefuseHold(humans);
	g_flSqProgress = 0.0;
	s_flSqDefuseHeld[SQ_TEAM_RED] = 0.0;
	s_flSqDefuseHeld[SQ_TEAM_BLU] = 0.0;
	if (g_bSqRace)
	{
		strcopy(g_sSqGoal, SQ_GOAL_LEN, "Race: defuse the bomb first; the other team in its zone pauses yours");
	}
	else if (robot != 0)
	{
		int cls = view_as<int>(TF2_GetPlayerClass(robot));
		FormatEx(g_sSqGoal, SQ_GOAL_LEN, "Defuse the bomb %s %s robot planted: stand in its zone", cls == view_as<int>(TFClass_Engineer) ? "an" : "a",
			cls > 0 && cls < 10 ? g_sSqClassNames[cls] : "rogue");
	}
	else if (mvm)
	{
		strcopy(g_sSqGoal, SQ_GOAL_LEN, "Defuse the bomb the robots planted: stand in its zone");
	}
	else
	{
		strcopy(g_sSqGoal, SQ_GOAL_LEN, "Defuse the bomb: stand in its zone, the enemy will guard it");
	}
	return true;
}

/** PvP, once: the enemy team learns that it should guard the bomb. */
static void SideQuestDefuse_TellEnemy()
{
	if (QL_IsMvM())
	{
		return;
	}
	char tag[48];
	char label[8];
	SideQuestHud_Tag(tag, sizeof(tag));
	SideQuest_TeamLabel(g_iSqTeam, label, sizeof(label));
	int enemy = SideQuest_Enemy(g_iSqTeam);
	for (int client = 1; client <= MaxClients; client++)
	{
		if (QL_IsHuman(client) && GetClientTeam(client) == enemy)
		{
			Titan_PrintPlain(client, "%s: guard the bomb! Stand in its zone to stop %s's defuse until it blows.", tag, label);
		}
	}
}

/** A point just over the bomb, for its sounds and the blast. */
static void SideQuestDefuse_Above(float at[3], float height)
{
	at[0] = g_flSqZone[0];
	at[1] = g_flSqZone[1];
	at[2] = g_flSqZone[2] + height;
}

/** The clock ran out: an explosion and its sound at the bomb, and no damage. */
static void SideQuestDefuse_Explode()
{
	float at[3];
	SideQuestDefuse_Above(at, 24.0);
	Titan_CreateParticleAt(SQ_DEFUSE_BLAST, at, 4.0);
	Titan_CreateParticleAt(SQ_DEFUSE_FLASH, at, 3.0);
	EmitSoundToAll(SQ_DEFUSE_SOUND_BOOM, SOUND_FROM_WORLD, SNDCHAN_AUTO, SNDLEVEL_RAIDSIREN, SND_NOFLAGS, SNDVOL_NORMAL, SNDPITCH_NORMAL, -1, at);
}

/** Race: each team's own bar on the one bomb. */
static int SideQuestDefuse_RaceTick(bool timeUp, char[] status, int maxlen, char[] why, int whyLen)
{
	int red;
	int blu;
	SideQuestZone_CountTeams(red, blu);
	s_flSqDefuseHeld[SQ_TEAM_RED] = SideQuest_DefuseStep(s_flSqDefuseHeld[SQ_TEAM_RED], g_flSqGoal, red, blu, SQ_TICK);
	s_flSqDefuseHeld[SQ_TEAM_BLU] = SideQuest_DefuseStep(s_flSqDefuseHeld[SQ_TEAM_BLU], g_flSqGoal, blu, red, SQ_TICK);
	g_flSqRaceScore[SQ_TEAM_RED] = float(SideQuest_Percent(s_flSqDefuseHeld[SQ_TEAM_RED], g_flSqGoal));
	g_flSqRaceScore[SQ_TEAM_BLU] = float(SideQuest_Percent(s_flSqDefuseHeld[SQ_TEAM_BLU], g_flSqGoal));
	SideQuestZone_RingFor(SideQuest_RaceHolder(red, blu), red > 0 && blu > 0);
	SideQuestPoint_Tick(SideQuest_RaceHolder(red, blu), red > 0 && blu > 0);
	SideQuestRace_Status(red, blu, " defused", status, maxlen);
	return SideQuestDuel_Result(SideQuest_DuelFirst(s_flSqDefuseHeld[SQ_TEAM_RED] >= g_flSqGoal, s_flSqDefuseHeld[SQ_TEAM_BLU] >= g_flSqGoal,
		s_flSqDefuseHeld[SQ_TEAM_RED], s_flSqDefuseHeld[SQ_TEAM_BLU], timeUp), "the bomb went off", why, whyLen);
}

int SideQuestDefuse_Tick(bool timeUp, char[] status, int maxlen, char[] why, int whyLen)
{
	if (g_bSqRace)
	{
		s_bSqDefuseTold = true; // both teams defuse: nobody guards
	}
	if (!s_bSqDefuseTold)
	{
		s_bSqDefuseTold = true; // after the start call-out, not before it
		SideQuestDefuse_TellEnemy();
	}
	int owners;
	int enemies;
	int result;
	if (g_bSqRace)
	{
		result = SideQuestDefuse_RaceTick(timeUp, status, maxlen, why, whyLen);
	}
	else
	{
		SideQuestZone_Count(owners, enemies);
		g_flSqProgress = SideQuest_DefuseStep(g_flSqProgress, g_flSqGoal, owners, enemies, SQ_TICK);
		SideQuestZone_Ring(enemies > 0);
		SideQuestPoint_Tick(owners > 0 ? g_iSqTeam : 0, owners > 0 && enemies > 0);
		SideQuestDefuse_Status(owners, enemies, status, maxlen);
		result = SideQuest_DefuseResult(g_flSqProgress, g_flSqGoal, timeUp);
	}
	if (result < 0)
	{
		if (!g_bSqRace)
		{
			strcopy(why, whyLen, "the bomb went off");
		}
		SideQuestDefuse_Explode();
	}
	else if (result == 0 && SideQuest_DefuseBeeps(SideQuest_Left(), s_iSqDefuseTick++))
	{
		float at[3];
		SideQuestDefuse_Above(at, 16.0);
		EmitSoundToAll(SQ_DEFUSE_SOUND_BEEP, SOUND_FROM_WORLD, SNDCHAN_AUTO, SNDLEVEL_NORMAL, SND_NOFLAGS, 0.6, SNDPITCH_NORMAL, -1, at);
	}
	return result;
}

static void SideQuestDefuse_Status(int owners, int enemies, char[] status, int maxlen)
{
	int percent = SideQuest_Percent(g_flSqProgress, g_flSqGoal);
	if (enemies > 0)
	{
		FormatEx(status, maxlen, "Defusing %d%%, paused: %s on the bomb", percent, QL_IsMvM() ? "a robot" : "an enemy");
	}
	else if (owners > 1)
	{
		FormatEx(status, maxlen, "Defusing %d%%, %d defusing", percent, owners);
	}
	else
	{
		FormatEx(status, maxlen, "Defusing %d%%", percent);
	}
}

void SideQuestDefuse_Markers()
{
	char text[48];
	if (g_bSqRace)
	{
		char score[40];
		SideQuestRace_Score(score, sizeof(score));
		FormatEx(text, sizeof(text), "Bomb: %s", score);
	}
	else
	{
		FormatEx(text, sizeof(text), "Bomb: %d%% defused", SideQuest_Percent(g_flSqProgress, g_flSqGoal));
	}
	SideQuestHud_Mark(SQ_ANNOTATION_ID + 3, 0, g_flSqZone, text);
}

/** Killing an enemy at the bomb (twice the zone's reach) helps the defuse. */
void SideQuestDefuse_OnDeath(int victim, int attacker, int assister)
{
	if (victim <= 0 || victim > MaxClients || !IsClientInGame(victim) || GetClientTeam(victim) != SideQuest_Enemy(g_iSqTeam))
	{
		return;
	}
	float pos[3];
	GetClientAbsOrigin(victim, pos);
	if (GetVectorDistance(pos, g_flSqZone) <= SQ_ZONE_RADIUS * 2.0)
	{
		SideQuestKinds_Credit(victim, attacker, assister);
	}
}

/** The boss bar is the bomb's fuse: the clock left, in tenths of a second. */
bool SideQuestDefuse_BarHealth(int &health, int &most, char[] name, int maxlen)
{
	most = g_iSqSeconds * 10;
	health = RoundToCeil((g_flSqEndsAt - GetGameTime()) * 10.0);
	if (health < 0)
	{
		health = 0;
	}
	else if (health > most)
	{
		health = most;
	}
	strcopy(name, maxlen, "The bomb's fuse");
	return most > 0;
}

void SideQuestDefuse_End()
{
	int bomb = EntRefToEntIndex(s_iSqDefuseBomb);
	s_iSqDefuseBomb = INVALID_ENT_REFERENCE;
	if (bomb > MaxClients && IsValidEntity(bomb))
	{
		RemoveEntity(bomb);
	}
}
