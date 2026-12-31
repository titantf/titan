// titan-mvm: smaller waves below 6 defenders (titantf/titan#1073), with scale.sp. At a wave start
// the wave bar (tf_objective_resource) lists every kind of robot with its count and flags. Plain
// robots (no giants, tanks, support, mission robots such as sentry busters, spies, snipers and
// engineers) are cut: of each kind titan_mvm_scale_count percent per missing defender fewer spawn,
// spread over the wave, the first of each kind always. Defenders who join RED during the wave
// raise the percent for the rest of it (it never drops mid-wave). The leader of a squad that only
// follows it stays (scale-squad.sp, #5451). A cut robot is killed the frame after it
// spawns, in the robots' spawn, without a kill feed line or ragdoll. TF2 counts it as dead, so the
// wave still ends as designed, and its money drops in the robots' spawn, where TF2 gives a pack
// straight to the defenders (CCurrencyPack in a BLU spawn room or off the nav mesh): a small team
// gets the money of the whole wave. The wave bar shows only the robots that stay. The wave start
// says it in chat (in the supercharge green, #1153) and logs it; the wave end logs what was cut and the most robots alive at once.

/** Wave bar entries: 12 in each of the two arrays of tf_objective_resource. */
#define SCALE_SLOTS 24
#define SCALE_ICON_LEN 64
#include "scale-support.sp"
#include "scale-squad.sp"

// The running wave.
static bool g_bScaleRunning;        // a scaled wave runs (counts and logs)
static bool g_bScaleCutting;        // ... and robots of it are cut
static int g_iScaleWave;
static int g_iScaleKeep = 100;      // percent of the plain robots that stay
static int g_iScaleKinds;
static char g_sScaleKind[SCALE_SLOTS][SCALE_ICON_LEN];
static int g_iScaleKindSlot[SCALE_SLOTS];
static int g_iScaleKindTotal[SCALE_SLOTS];
static int g_iScaleKindSpawned[SCALE_SLOTS];
static int g_iScaleKindKept[SCALE_SLOTS];      // spawned and stayed, of the first total
static int g_iScaleKindKeptDead[SCALE_SLOTS];
static int g_iScaleWaveDefenders;   // most defenders seen in this wave
static int g_iScaleAll;             // robots on the wave bar at the start
static int g_iScalePlain;           // ... of them plain robots
static int g_iScaleStay;            // plain robots that stay
static int g_iScaleEnemiesAll;      // m_nMannVsMachineWaveEnemyCount at the start
static int g_iScaleEnemies = -1;    // m_nMannVsMachineWaveEnemyCount to show
static int g_iScaleCut;             // robots cut so far
static int g_iScaleKept;            // plain robots spawned and kept so far
static int g_iScalePeak;            // most robots alive at once
static int g_iScaleClientKind[MAXPLAYERS + 1];  // kind + 1 of a robot that stays, 0 none
static bool g_bScaleClientCut[MAXPLAYERS + 1];  // robot being cut

/** Plan the cut of this wave, log it and say it (retried: the wave bar was empty a frame ago). */
void Scale_StartWave(bool retried)
{
	Scale_EndWave();
	int defenders = g_iScaleDefenders;
	if (defenders <= 0)
	{
		return;
	}
	bool planned = Scale_PlanWave(defenders);
	if (!planned && !retried)
	{
		// The wave bar is empty this frame: plan on the next one.
		RequestFrame(Frame_ScaleStartWave);
		return;
	}
	int stay = g_iScaleStay + g_iScaleAll - g_iScalePlain;
	int alive = Scale_AliveNow();
	LogMessage("MvM scale wave %d start: %d defenders, %d of %d robots (%d%% of %d plain robots, %d giants, tanks, support and mission robots all stay), at most %d alive at once (server %d), robot health x%.2f, damage x%.2f (x1000 factor health x%.2f, damage x%.2f)", g_iScaleWave, defenders, stay, g_iScaleAll, g_iScaleKeep, g_iScalePlain, g_iScaleAll - g_iScalePlain, alive, g_iScaleAliveBase, Scale_Health(defenders), Scale_Damage(defenders), Scale_X1000Health(), Scale_X1000Damage());
	int health = RoundToNearest(Scale_Health(defenders) * 100.0);
	int damage = RoundToNearest(Scale_Damage(defenders) * 100.0);
	if (health == 100 && damage == 100 && stay == g_iScaleAll)
	{
		return;
	}
	char plural[2];
	strcopy(plural, sizeof(plural), defenders == 1 ? "" : "s");
	char xh[16], xd[16];
	Scale_Factor(Scale_X1000Health(), xh, sizeof(xh));
	Scale_Factor(Scale_X1000Damage(), xd, sizeof(xd));
	// Still no wave bar a frame later: no robot counts to tell, the health line only.
	if (defenders < SCALE_BASE && planned)
	{
		if (g_bScaleX1000)
		{
			Titan_PrintPlainAll("\x07ADFF2FRobots at %d%% health and %d%% damage, %d of %d robots this wave, at most %d at once, for %d defender%s (x1000: health x%s, damage x%s included).", health, damage, stay, g_iScaleAll, alive, defenders, plural, xh, xd);
			return;
		}
		Titan_PrintPlainAll("\x07ADFF2FRobots at %d%% health and %d%% damage, %d of %d robots this wave, at most %d at once, for %d defender%s.", health, damage, stay, g_iScaleAll, alive, defenders, plural);
		return;
	}
	if (g_bScaleX1000)
	{
		Titan_PrintPlainAll("\x07ADFF2FRobots at %d%% health and %d%% damage for %d defender%s (x1000: health x%s, damage x%s included).", health, damage, defenders, plural, xh, xd);
		return;
	}
	Titan_PrintPlainAll("\x07ADFF2FRobots at %d%% health and %d%% damage for %d defender%s.", health, damage, defenders, plural);
}

public void Frame_ScaleStartWave(any unused)
{
	if (Mvm_Playing())
	{
		Scale_StartWave(true);
	}
}

/** The wave bar entry `slot` (0 .. 23) of an int array property ("...Counts", "...Flags"). */
int Scale_SlotGet(int resource, const char[] prop, int slot)
{
	char name[64];
	FormatEx(name, sizeof(name), "%s%s", prop, slot < 12 ? "" : "2");
	return GetEntProp(resource, Prop_Send, name, 4, slot % 12);
}

static void Scale_SlotSet(int resource, const char[] prop, int slot, int value)
{
	char name[64];
	FormatEx(name, sizeof(name), "%s%s", prop, slot < 12 ? "" : "2");
	SetEntProp(resource, Prop_Send, name, value, 4, slot % 12);
}

void Scale_SlotIcon(int resource, int slot, char[] icon, int maxlen)
{
	GetEntPropString(resource, Prop_Data, slot < 12 ? "m_iszMannVsMachineWaveClassNames" : "m_iszMannVsMachineWaveClassNames2", icon, maxlen, slot % 12);
}

/**
 * Read the wave bar and pick the kinds of robots to cut: entries of plain robots whose icon no
 * giant, support or mission entry shares. False when the bar is still empty.
 */
static bool Scale_PlanWave(int defenders)
{
	int resource = Mvm_ObjectiveResource();
	if (resource == -1)
	{
		return false;
	}
	g_bScaleRunning = true;
	g_iScaleWave = Mvm_CurrentWave();
	g_iScaleKeep = Scale_CountOn() ? Scale_KeepPercent(defenders, g_cvScaleCount.FloatValue) : 100;
	char icons[SCALE_SLOTS][SCALE_ICON_LEN];
	int flags[SCALE_SLOTS];
	int counts[SCALE_SLOTS];
	for (int slot = 0; slot < SCALE_SLOTS; slot++)
	{
		counts[slot] = Scale_SlotGet(resource, "m_nMannVsMachineWaveClassCounts", slot);
		flags[slot] = Scale_SlotGet(resource, "m_nMannVsMachineWaveClassFlags", slot);
		Scale_SlotIcon(resource, slot, icons[slot], SCALE_ICON_LEN);
		if (counts[slot] > 0 && icons[slot][0] != '\0')
		{
			g_iScaleAll += counts[slot];
		}
	}
	if (g_iScaleAll == 0)
	{
		g_bScaleRunning = false;
		return false;
	}
	for (int slot = 0; slot < SCALE_SLOTS; slot++)
	{
		if (counts[slot] <= 0 || icons[slot][0] == '\0' || !Scale_CanCut(flags[slot]))
		{
			continue;
		}
		bool shared = false;
		for (int other = 0; other < SCALE_SLOTS; other++)
		{
			if (other != slot && !Scale_CanCut(flags[other]) && StrEqual(icons[other], icons[slot]))
			{
				shared = true;
				break;
			}
		}
		if (shared)
		{
			continue;
		}
		int kind = g_iScaleKinds++;
		strcopy(g_sScaleKind[kind], SCALE_ICON_LEN, icons[slot]);
		g_iScaleKindSlot[kind] = slot;
		g_iScaleKindTotal[kind] = counts[slot];
		g_iScalePlain += counts[slot];
		g_iScaleStay += Scale_Kept(counts[slot], g_iScaleKeep);
	}
	g_iScaleWaveDefenders = defenders;
	g_bScaleCutting = g_iScaleStay < g_iScalePlain;
	if (g_bScaleCutting)
	{
		g_iScaleEnemiesAll = GetEntProp(resource, Prop_Send, "m_nMannVsMachineWaveEnemyCount");
		Scale_Recount();
		Scale_WriteBar();
		// Once more after TF2 has set up the wave.
		CreateTimer(0.5, Timer_ScaleBar, _, TIMER_FLAG_NO_MAPCHANGE);
	}
	return true;
}

/** Plain robots that stay over the whole wave, and the wave's robot count to show. */
static void Scale_Recount()
{
	g_iScaleStay = 0;
	for (int kind = 0; kind < g_iScaleKinds; kind++)
	{
		g_iScaleStay += Scale_KindStay(g_iScaleKindTotal[kind], g_iScaleKindSpawned[kind], g_iScaleKindKept[kind], g_iScaleKeep);
	}
	g_iScaleEnemies = g_iScaleEnemiesAll - (g_iScalePlain - g_iScaleStay);
}

/**
 * Defenders joined RED during the wave: the rest of the wave follows them (a team that waits in
 * spectator at the wave start or joins late gets the wave of its real size). The percent only
 * rises; fewer defenders keep the wave as it is.
 */
void Scale_WaveDefenders(int defenders)
{
	if (!g_bScaleCutting || defenders <= g_iScaleWaveDefenders)
	{
		return;
	}
	g_iScaleWaveDefenders = defenders;
	int keep = Scale_KeepPercent(defenders, g_cvScaleCount.FloatValue);
	if (keep <= g_iScaleKeep)
	{
		return;
	}
	g_iScaleKeep = keep;
	Scale_Recount();
	Scale_WriteBar();
	LogMessage("MvM scale wave %d: %d defenders now, %d%% of the plain robots from here, %d of %d robots this wave", g_iScaleWave, defenders, keep, g_iScaleStay + g_iScaleAll - g_iScalePlain, g_iScaleAll);
}

/** The wave bar shows the robots that stay: of each cut kind, the ones still to come or alive. */
static void Scale_WriteBar()
{
	if (!g_bScaleCutting)
	{
		return;
	}
	int resource = Mvm_ObjectiveResource();
	if (resource == -1)
	{
		return;
	}
	Scale_LeftKinds();
	for (int kind = 0; kind < g_iScaleKinds; kind++)
	{
		int shown = Scale_KindStay(g_iScaleKindTotal[kind], g_iScaleKindSpawned[kind], g_iScaleKindKept[kind], g_iScaleKeep) - g_iScaleKindKeptDead[kind];
		if (shown < 0)
		{
			shown = 0;
		}
		Scale_SlotSet(resource, "m_nMannVsMachineWaveClassCounts", g_iScaleKindSlot[kind], shown);
		Scale_SlotSet(resource, "m_bMannVsMachineWaveClassActive", g_iScaleKindSlot[kind], shown > 0 ? 1 : 0);
	}
	if (g_iScaleEnemies > 0)
	{
		SetEntProp(resource, Prop_Send, "m_nMannVsMachineWaveEnemyCount", g_iScaleEnemies);
	}
}

public Action Timer_ScaleBar(Handle timer)
{
	Scale_WriteBar();
	return Plugin_Stop;
}

public void Frame_ScaleBar(any unused)
{
	Scale_WriteBar();
}

/** A kept robot whose icon changed (titan-legends made it a legend, no wave member: #1294) left its kind. */
static void Scale_LeftKinds()
{
	char icon[SCALE_ICON_LEN];
	for (int client = 1; client <= MaxClients; client++)
	{
		int kind = g_iScaleClientKind[client] - 1;
		if (kind >= 0 && kind < g_iScaleKinds && IsClientInGame(client) && IsPlayerAlive(client)
			&& GetEntPropString(client, Prop_Send, "m_iszClassIcon", icon, sizeof(icon)) >= 0 && !StrEqual(icon, g_sScaleKind[kind]))
		{
			Scale_KeptGone(client);
		}
	}
}

static int Scale_FindKind(const char[] icon)
{
	for (int kind = 0; kind < g_iScaleKinds; kind++)
	{
		if (StrEqual(g_sScaleKind[kind], icon))
		{
			return kind;
		}
	}
	return -1;
}

bool Scale_IsRobot(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client) && IsFakeClient(client)
		&& !IsClientSourceTV(client) && !IsClientReplay(client) && GetClientTeam(client) == view_as<int>(TFTeam_Blue);
}

public void Event_ScaleSpawn(Event event, const char[] name, bool dontBroadcast)
{
	if (!g_bScaleRunning)
	{
		return;
	}
	int userid = event.GetInt("userid");
	if (Scale_IsRobot(GetClientOfUserId(userid)))
	{
		ScaleSquad_Spawned(GetClientOfUserId(userid));
		// The populator sets the robot up (class icon, giant) right after the spawn.
		RequestFrame(Frame_ScaleSpawn, userid);
	}
}

public void Frame_ScaleSpawn(any userid)
{
	int client = GetClientOfUserId(userid);
	if (!g_bScaleRunning || !Scale_IsRobot(client) || !IsPlayerAlive(client))
	{
		return;
	}
	if (g_iScaleClientKind[client] > 0)
	{
		// Respawned without a death seen: the robot before it is gone.
		Scale_KeptGone(client);
	}
	if (g_bScaleCutting && GetEntProp(client, Prop_Send, "m_bIsMiniBoss") == 0)
	{
		char icon[SCALE_ICON_LEN];
		GetEntPropString(client, Prop_Send, "m_iszClassIcon", icon, sizeof(icon));
		int kind = Scale_FindKind(icon);
		if (kind != -1)
		{
			int index = g_iScaleKindSpawned[kind]++;
			bool cut = !Scale_Keeps(index, g_iScaleKindTotal[kind], g_iScaleKeep);
			bool leads = cut && ScaleSquad_Leads(client);
			if (cut && !leads)
			{
				g_bScaleClientCut[client] = true;
				ForcePlayerSuicide(client);
				if (!IsPlayerAlive(client))
				{
					g_iScaleCut++;
					return;
				}
				g_bScaleClientCut[client] = false;
				LogMessage("MvM scale: robot %N (%s) did not die when cut, it stays", client, icon);
			}
			g_iScaleKept++;
			if (index < g_iScaleKindTotal[kind])
			{
				g_iScaleClientKind[client] = kind + 1;
				g_iScaleKindKept[kind]++;
			}
			if (leads)
			{
				// One more than planned: the wave bar counts it.
				Scale_Recount();
				Scale_WriteBar();
				LogMessage("MvM scale: robot %N (%s) stays, robots that spawned with it ignore the bomb and only follow their leader (#5451)", client, icon);
			}
		}
	}
	int alive = 0;
	for (int other = 1; other <= MaxClients; other++)
	{
		if (Scale_IsRobot(other) && IsPlayerAlive(other))
		{
			alive++;
		}
	}
	if (alive > g_iScalePeak)
	{
		g_iScalePeak = alive;
	}
}

/** A robot that stayed died or left: one fewer on the wave bar. */
static void Scale_KeptGone(int client)
{
	int kind = g_iScaleClientKind[client] - 1;
	g_iScaleClientKind[client] = 0;
	if (kind >= 0 && kind < g_iScaleKinds)
	{
		g_iScaleKindKeptDead[kind]++;
	}
}

public Action Event_ScaleDeath(Event event, const char[] name, bool dontBroadcast)
{
	int userid = event.GetInt("userid");
	int client = GetClientOfUserId(userid);
	if (client == 0 || !g_bScaleRunning)
	{
		return Plugin_Continue;
	}
	if (g_bScaleClientCut[client])
	{
		// A cut robot: no kill feed line, no ragdoll.
		g_bScaleClientCut[client] = false;
		event.BroadcastDisabled = true;
		RequestFrame(Frame_ScaleCutDead, userid);
		return Plugin_Continue;
	}
	if ((event.GetInt("death_flags") & TF_DEATHFLAG_DEADRINGER) != 0)
	{
		return Plugin_Continue;
	}
	if (g_iScaleClientKind[client] > 0)
	{
		Scale_KeptGone(client);
	}
	if (g_bScaleCutting && Scale_IsRobot(client))
	{
		// TF2 takes one off the robot's wave bar entry: show the robots that stay again.
		RequestFrame(Frame_ScaleBar);
	}
	return Plugin_Continue;
}

public void Frame_ScaleCutDead(any userid)
{
	int client = GetClientOfUserId(userid);
	if (client != 0 && IsClientInGame(client) && !IsPlayerAlive(client))
	{
		int ragdoll = GetEntPropEnt(client, Prop_Send, "m_hRagdoll");
		if (ragdoll > MaxClients && IsValidEntity(ragdoll))
		{
			RemoveEntity(ragdoll);
		}
	}
	Scale_WriteBar();
}

void Scale_OnDisconnect(int client)
{
	if (g_iScaleClientKind[client] > 0)
	{
		Scale_KeptGone(client);
		RequestFrame(Frame_ScaleBar);
	}
	g_bScaleClientCut[client] = false;
}

public void Event_ScaleWaveEnd(Event event, const char[] name, bool dontBroadcast)
{
	if (!g_bScaleRunning)
	{
		return;
	}
	int credits = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Mvm_IsHuman(client) && GetClientTeam(client) == view_as<int>(TFTeam_Red))
		{
			int cash = GetEntProp(client, Prop_Send, "m_nCurrency");
			if (cash > credits)
			{
				credits = cash;
			}
		}
	}
	LogMessage("MvM scale wave %d end (%s): %d robots cut at spawn, %d plain robots spawned and kept, most alive at once %d (limit %d), defender credits %d", g_iScaleWave, name, g_iScaleCut, g_iScaleKept, g_iScalePeak, Scale_AliveNow(), credits);
	Scale_EndWave();
}

/** No wave runs: forget its plan. */
void Scale_EndWave()
{
	g_bScaleRunning = false;
	g_bScaleCutting = false;
	g_iScaleKinds = 0;
	g_iScaleAll = 0;
	g_iScalePlain = 0;
	g_iScaleStay = 0;
	g_iScaleWaveDefenders = 0;
	g_iScaleEnemiesAll = 0;
	g_iScaleEnemies = -1;
	g_iScaleCut = 0;
	g_iScaleKept = 0;
	g_iScalePeak = 0;
	g_iScaleKeep = 100;
	for (int kind = 0; kind < SCALE_SLOTS; kind++)
	{
		g_iScaleKindSpawned[kind] = 0;
		g_iScaleKindKept[kind] = 0;
		g_iScaleKindKeptDead[kind] = 0;
	}
	for (int client = 0; client <= MaxClients; client++)
	{
		g_iScaleClientKind[client] = 0;
		g_bScaleClientCut[client] = false;
	}
}
