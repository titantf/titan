// titan-missions: the supply run side quest (#1185, Renown's second batch,
// renowntf/renown#281 item 6). A briefcase (TF2's intel model) lies at a free
// nav spot on the quest team's side; the drop zone, the beam ring, is on the
// far side (SideQuestZone_FindRoute, at least SQ_SUPPLY_APART away).
//   won     a quest team human carries the briefcase into the drop zone
//   failed  the clock runs out, or the dropped briefcase lies on the ground
//           for SQ_SUPPLY_GROUND seconds (it returns)
// A living human of the quest team takes it by walking over it; the carrier
// wears it on their back, has TF2's outline and a marker for every player.
// Death, leaving or a team change drops it where the carrier was. Never on
// CTF maps (the map's own intel). MvM: only while a wave runs, and every 2 s
// the robots are told where the carrier is (TF2's bot VScript
// DelayedThreatNotice). Carriers, teammates near the carrier and kills near
// the briefcase contribute. The rules are in sidequest-supply-rules.sp.
// PvP race (#1274): a neutral (gold) briefcase and the drop zone lie at two
// fair spots; either team takes it, and the team that delivers it wins. A
// dropped briefcase stays where it fell for anyone to take; out of reach (a
// death pit, a spawn room, no ground) it goes back to its pickup spot (#6424).

#define SQ_SUPPLY_MODEL "models/flag/briefcase.mdl"
#define SQ_SUPPLY_NAME "titan_sidequest_supply"
#define SQ_SUPPLY_NEAR 600.0 // a teammate this close to the briefcase helps, and kills this close count

static int s_iSqSupplyCase = INVALID_ENT_REFERENCE;
static int s_iSqSupplyGlow = INVALID_ENT_REFERENCE;
static int s_iSqSupplyUser;       // userid of the carrier, 0 none
float g_flSqSupplyAt[3];   // where the briefcase lies, or the carrier's last spot
static float s_flSqSupplyHome[3]; // its pickup spot
static float s_flSqSupplyDropped; // game time it was dropped, 0 at its pickup spot or carried
static int s_iSqSupplyTeam;       // the carrier's team

void SideQuestSupply_Init()
{
}

void SideQuestSupply_OnMapStart()
{
	PrecacheModel(SQ_SUPPLY_MODEL, true);
	s_iSqSupplyCase = INVALID_ENT_REFERENCE;
	s_iSqSupplyGlow = INVALID_ENT_REFERENCE;
	s_iSqSupplyUser = 0;
	s_flSqSupplyDropped = 0.0;
}

/** A CTF map: its name, or TF2's intel on it (MvM's bomb aside). */
static bool SideQuestSupply_CtfMap()
{
	char path[PLATFORM_MAX_PATH];
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(path, sizeof(path));
	if (!GetMapDisplayName(path, map, sizeof(map)))
	{
		strcopy(map, sizeof(map), path);
	}
	return SideQuest_SupplyBlocked(map, FindEntityByClassname(-1, "item_teamflag") != -1, QL_IsMvM());
}

/** Never on CTF maps; MvM while a wave runs. */
bool SideQuestSupply_CanStart()
{
	return !SideQuestSupply_CtfMap() && (!QL_IsMvM() || SideQuestMvM_WaveRunning()) && Titan_CanSpawnEntity();
}

static void SideQuestSupply_Remove(int reference)
{
	int entity = EntRefToEntIndex(reference);
	if (entity > MaxClients && IsValidEntity(entity))
	{
		RemoveEntity(entity);
	}
}

/**
 * The briefcase at `spot` in the quest team's colour, turned at random, with
 * its outline through walls (stock tf_glow). False when it could not be made.
 */
static bool SideQuestSupply_Spawn(const float spot[3])
{
	if (!Titan_CanSpawnEntity())
	{
		return false;
	}
	int box = CreateEntityByName("prop_dynamic_override");
	if (box <= MaxClients)
	{
		return false;
	}
	DispatchKeyValue(box, "model", SQ_SUPPLY_MODEL);
	DispatchKeyValue(box, "solid", "0");
	DispatchKeyValue(box, "skin", g_bSqRace ? "2" : (g_iSqTeam == view_as<int>(TFTeam_Red) ? "0" : "1"));
	DispatchKeyValue(box, "targetname", SQ_SUPPLY_NAME);
	if (!DispatchSpawn(box))
	{
		RemoveEntity(box);
		return false;
	}
	float angles[3];
	angles[1] = GetRandomFloat(0.0, 360.0);
	TeleportEntity(box, spot, angles, NULL_VECTOR);
	s_iSqSupplyCase = EntIndexToEntRef(box);
	SideQuestSupply_Remove(s_iSqSupplyGlow);
	s_iSqSupplyGlow = INVALID_ENT_REFERENCE;
	int glow = CreateEntityByName("tf_glow");
	if (glow > MaxClients)
	{
		DispatchKeyValue(glow, "target", SQ_SUPPLY_NAME);
		DispatchKeyValue(glow, "GlowColor", g_bSqRace ? "255 215 0 255" : (g_iSqTeam == view_as<int>(TFTeam_Red) ? "255 80 80 255" : "90 160 255 255"));
		DispatchSpawn(glow);
		AcceptEntityInput(glow, "Enable");
		s_iSqSupplyGlow = EntIndexToEntRef(glow);
	}
	return true;
}

/** TF2's outline on a player (as sidequest-laststand.sp). */
static void SideQuestSupply_Outline(int client, bool on)
{
	if (client > 0 && IsClientInGame(client) && HasEntProp(client, Prop_Send, "m_bGlowEnabled"))
	{
		SetEntProp(client, Prop_Send, "m_bGlowEnabled", on ? 1 : 0);
	}
}

/** The carrier while in game, alive and on the team it took the briefcase for, else 0. */
int SideQuestSupply_Carrier()
{
	int client = s_iSqSupplyUser != 0 ? GetClientOfUserId(s_iSqSupplyUser) : 0;
	if (client <= 0 || !IsClientInGame(client) || GetClientTeam(client) != s_iSqSupplyTeam || !IsPlayerAlive(client))
	{
		return 0;
	}
	return client;
}

bool SideQuestSupply_Setup(char[] why, int maxlen)
{
	SideQuestSupply_End();
	if (SideQuestSupply_CtfMap())
	{
		strcopy(why, maxlen, "not on CTF maps");
		return false;
	}
	if (QL_IsMvM() && !SideQuestMvM_WaveRunning())
	{
		strcopy(why, maxlen, "no wave is running");
		return false;
	}
	float from[3];
	float to[3];
	bool route = g_bSqRace ? SideQuestZone_FindFairRoute(from, to, SQ_SUPPLY_APART) : SideQuestZone_FindRoute(from, to, SQ_SUPPLY_APART);
	if (!route)
	{
		strcopy(why, maxlen, "no pickup spot and drop zone far enough apart on this map");
		return false;
	}
	SideQuestZone_Set(to);
	g_flSqSupplyAt = from;
	s_flSqSupplyHome = from;
	if (!SideQuestSupply_Spawn(from))
	{
		strcopy(why, maxlen, "the briefcase could not be placed (no free entity)");
		return false;
	}
	g_flSqGoal = GetVectorDistance(from, to);
	g_flSqProgress = 0.0;
	strcopy(g_sSqGoal, SQ_GOAL_LEN, g_bSqRace ? "Race: carry the supplies to the drop zone first, every player sees the carrier"
		: "Carry the supplies to the drop zone, every enemy sees the carrier");
	return true;
}

/** `client` takes the briefcase: on their back (TF2's "flag" attachment), outlined, told. */
static void SideQuestSupply_Take(int client)
{
	s_iSqSupplyUser = GetClientUserId(client);
	s_iSqSupplyTeam = GetClientTeam(client);
	s_flSqSupplyDropped = 0.0;
	g_bSqContributor[client] = true;
	GetClientAbsOrigin(client, g_flSqSupplyAt);
	int box = EntRefToEntIndex(s_iSqSupplyCase);
	if (box > MaxClients && IsValidEntity(box))
	{
		TeleportEntity(box, g_flSqSupplyAt, NULL_VECTOR, NULL_VECTOR);
		// A custom player model may lack the attachment: then it rides at their feet.
		Titan_SetParent(client, box, LookupEntityAttachment(client, "flag") != 0 ? "flag" : "");
	}
	SideQuestSupply_Outline(client, true);
	char tag[48];
	SideQuestHud_Tag(tag, sizeof(tag));
	char name[TITAN_CHAT_NAME_BYTES];
	QL_FormatName(client, name, sizeof(name));
	Titan_PrintNamed(0, "%s: %s\x01 has the supplies! Get them to the drop zone.", tag, name);
	PrintCenterText(client, "SUPPLY RUN: every enemy sees you. Get to the drop zone!");
	LogMessage("Team contract supply: %N took the briefcase", client);
	SideQuestSupply_Markers();
}

/** Falls to the ground. False where not everybody can get it: a death pit (its floor or the trigger above it), a spawn room, no ground. */
static bool SideQuestSupply_Land()
{
	bool pit = TitanSpots_InTrigger(g_flSqSupplyAt, TITAN_SPOTS_HURTS, 0.0);
	return SideQuestZone_Floor(g_flSqSupplyAt) && !pit && !TitanSpots_InTrigger(g_flSqSupplyAt, TITAN_SPOTS_HURTS, 0.0)
		&& !TitanSpots_InTrigger(g_flSqSupplyAt, TITAN_SPOTS_ROOMS, 0.0);
}

/** The carrier lost it (`how`): it falls to the ground at g_flSqSupplyAt and the ground timer starts. */
static void SideQuestSupply_Drop(const char[] how)
{
	int client = s_iSqSupplyUser != 0 ? GetClientOfUserId(s_iSqSupplyUser) : 0;
	SideQuestSupply_Outline(client, false);
	s_iSqSupplyUser = 0;
	bool back = !SideQuestSupply_Land() && g_bSqRace; // a race has no return by time
	if (back)
	{
		g_flSqSupplyAt = s_flSqSupplyHome;
	}
	s_flSqSupplyDropped = back ? 0.0 : GetGameTime();
	int box = EntRefToEntIndex(s_iSqSupplyCase);
	if (box > MaxClients && IsValidEntity(box))
	{
		AcceptEntityInput(box, "ClearParent");
		float angles[3];
		angles[1] = GetRandomFloat(0.0, 360.0);
		TeleportEntity(box, g_flSqSupplyAt, angles, NULL_VECTOR);
	}
	else if (!SideQuestSupply_Spawn(g_flSqSupplyAt))
	{
		LogError("Team contract supply: the dropped briefcase could not be made again");
	}
	char tag[48];
	SideQuestHud_Tag(tag, sizeof(tag));
	if (back)
	{
		Titan_PrintPlainAll("%s: the supplies were dropped out of reach (%s). They are back where they started.", tag, how);
	}
	else if (g_bSqRace)
	{
		Titan_PrintPlainAll("%s: the supplies were dropped (%s)! Either team can grab them.", tag, how);
	}
	else
	{
		Titan_PrintPlainAll("%s: the supplies were dropped (%s)! Pick them up within %d s or they return.", tag, how, RoundToFloor(SQ_SUPPLY_GROUND));
	}
	SideQuestHud_Sound(SQ_SOUND_LOW);
	LogMessage("Team contract supply: the briefcase was dropped (%s)%s", how, back ? " out of reach, back to its pickup spot" : "");
	SideQuestSupply_Markers();
}

/** A living human of the quest team within reach of the lying briefcase, else 0. */
static int SideQuestSupply_Picker()
{
	float pos[3];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (SideQuestRole_Rank(client) == SQ_ROLE_NEVER)
		{
			continue;
		}
		GetClientAbsOrigin(client, pos);
		int team = GetClientTeam(client);
		bool racer = g_bSqRace && (team == SQ_TEAM_RED || team == SQ_TEAM_BLU);
		if (SideQuest_SupplyCanPick(team, racer ? team : g_iSqTeam, IsPlayerAlive(client), pos, g_flSqSupplyAt))
		{
			return client;
		}
	}
	return 0;
}

/** Living humans of the quest team near the carrier (they contribute), without the carrier. */
static int SideQuestSupply_Escorts(int carrier)
{
	int near = 0;
	float pos[3];
	for (int mate = 1; mate <= MaxClients; mate++)
	{
		if (mate == carrier || !QL_IsHuman(mate) || !SideQuest_IsLiving(mate, s_iSqSupplyTeam))
		{
			continue;
		}
		GetClientAbsOrigin(mate, pos);
		if (GetVectorDistance(pos, g_flSqSupplyAt) <= SQ_SUPPLY_NEAR)
		{
			g_bSqContributor[mate] = true;
			near++;
		}
	}
	return near;
}

int SideQuestSupply_Tick(bool timeUp, char[] status, int maxlen, char[] why, int whyLen)
{
	SideQuestZone_RingFor(g_bSqRace ? 0 : g_iSqTeam, s_flSqSupplyDropped > 0.0);
	int carrier = SideQuestSupply_Carrier();
	if (carrier != 0 && SideQuestRole_Leaves(carrier))
	{
		SideQuestSupply_Drop("the carrier went AFK"); // #1957
		carrier = 0;
	}
	else if (carrier == 0 && s_iSqSupplyUser != 0)
	{
		// Left, changed team or died unseen: it falls where they were last.
		SideQuestSupply_Drop("the carrier is gone");
	}
	else if (carrier == 0)
	{
		carrier = SideQuestSupply_Picker();
		if (carrier > 0)
		{
			SideQuestSupply_Take(carrier);
		}
	}
	if (carrier > 0)
	{
		GetClientAbsOrigin(carrier, g_flSqSupplyAt);
		g_bSqContributor[carrier] = true;
	}
	bool delivered = carrier > 0 && SideQuest_SupplyWithin(g_flSqSupplyAt, g_flSqZone, SQ_ZONE_RADIUS, SQ_ZONE_HEIGHT);
	float groundLeft = SideQuest_SupplyGroundLeft(s_flSqSupplyDropped, GetGameTime());
	if (g_bSqRace && groundLeft <= 0.0)
	{
		s_flSqSupplyDropped = 0.0; // a race: it stays where it fell
		groundLeft = SQ_SUPPLY_GROUND;
	}
	g_flSqProgress = delivered ? g_flSqGoal : SideQuest_SupplyProgress(g_flSqGoal, GetVectorDistance(g_flSqSupplyAt, g_flSqZone));
	int percent = SideQuest_Percent(g_flSqProgress, g_flSqGoal);
	if (g_bSqRace && carrier > 0 && float(percent) > g_flSqRaceScore[s_iSqSupplyTeam])
	{
		g_flSqRaceScore[s_iSqSupplyTeam] = float(percent);
	}
	if (carrier > 0)
	{
		int near = SideQuestSupply_Escorts(carrier);
		char player[MAX_NAME_LENGTH];
		Titan_CleanClientName(carrier, player, sizeof(player));
		FormatEx(status, maxlen, g_bSqRace ? "%s carries them" : "%s carries them, %d%% there, %d escorting", player, percent, near);
	}
	else if (s_flSqSupplyDropped > 0.0)
	{
		FormatEx(status, maxlen, "Supplies dropped! %d s to pick them up", RoundToCeil(groundLeft));
	}
	else
	{
		strcopy(status, maxlen, "Pick up the supplies at the marker");
	}
	if (g_bSqRace)
	{
		char score[40];
		SideQuestRace_Score(score, sizeof(score));
		Format(status, maxlen, "%s. %s", score, status);
		return SideQuestDuel_Result(delivered ? s_iSqSupplyTeam : (timeUp ? -1 : 0), "the supplies did not reach the drop zone in time", why, whyLen);
	}
	int result = SideQuest_SupplyResult(delivered, groundLeft, timeUp);
	if (result > 0)
	{
		LogMessage("Team contract supply: %N delivered the briefcase", carrier);
	}
	else if (result < 0)
	{
		strcopy(why, whyLen, groundLeft <= 0.0 ? "the dropped supplies lay on the ground too long" : "the supplies did not reach the drop zone in time");
	}
	return result;
}

/** MvM: every living robot out of its spawn room notices the carrier (TF2's bot VScript). */
static void SideQuestSupply_Threat(int carrier)
{
	if (!QL_IsMvM())
	{
		return;
	}
	char code[96];
	FormatEx(code, sizeof(code), "self.DelayedThreatNotice(PlayerInstanceFromIndex(%d), 0.1)", carrier);
	int enemy = SideQuest_Enemy(g_iSqTeam);
	for (int robot = 1; robot <= MaxClients; robot++)
	{
		if (IsClientInGame(robot) && IsFakeClient(robot) && !g_bSqBot[robot] && IsPlayerAlive(robot) && GetClientTeam(robot) == enemy
			&& !TF2_IsPlayerInCondition(robot, TFCond_UberchargedHidden))
		{
			SetVariantString(code);
			AcceptEntityInput(robot, "RunScriptCode");
		}
	}
}

void SideQuestSupply_Markers()
{
	SideQuestHud_Mark(SQ_ANNOTATION_ID + 3, 0, g_flSqZone, "Supply drop zone");
	int carrier = SideQuestSupply_Carrier();
	if (carrier > 0)
	{
		float none[3];
		SideQuestHud_Mark(SQ_ANNOTATION_ID + 10, carrier, none, "Supply carrier");
		SideQuestSupply_Outline(carrier, true); // a respawn or a class change resets it
		SideQuestSupply_Threat(carrier);
		return;
	}
	char text[48];
	if (s_flSqSupplyDropped > 0.0)
	{
		FormatEx(text, sizeof(text), "Dropped supplies: %d s", RoundToCeil(SideQuest_SupplyGroundLeft(s_flSqSupplyDropped, GetGameTime())));
	}
	else
	{
		strcopy(text, sizeof(text), "Supplies");
	}
	SideQuestHud_Mark(SQ_ANNOTATION_ID + 10, 0, g_flSqSupplyAt, text);
}

/** The carrier's death drops the briefcase there; killing an enemy near the briefcase helps. */
void SideQuestSupply_OnDeath(int victim, int attacker, int assister)
{
	if (victim <= 0 || victim > MaxClients || !IsClientInGame(victim))
	{
		return;
	}
	if (s_iSqSupplyUser != 0 && GetClientUserId(victim) == s_iSqSupplyUser)
	{
		GetClientAbsOrigin(victim, g_flSqSupplyAt);
		SideQuestSupply_Drop("the carrier went down");
		return;
	}
	if (GetClientTeam(victim) != SideQuest_Enemy(g_iSqTeam))
	{
		return;
	}
	int carrier = SideQuestSupply_Carrier();
	if (carrier > 0)
	{
		GetClientAbsOrigin(carrier, g_flSqSupplyAt);
	}
	float pos[3];
	GetClientAbsOrigin(victim, pos);
	if (GetVectorDistance(pos, g_flSqSupplyAt) <= SQ_SUPPLY_NEAR)
	{
		SideQuestKinds_Credit(victim, attacker, assister);
	}
}

/**
 * The boss bar: the carrier's health while carried, the ground timer while
 * dropped (tenths of a second), else the clock (as the bomb's fuse).
 */
bool SideQuestSupply_BarHealth(int &health, int &most, char[] name, int maxlen)
{
	int carrier = SideQuestSupply_Carrier();
	if (carrier > 0)
	{
		health = GetClientHealth(carrier);
		int resource = GetPlayerResourceEntity();
		most = resource != -1 ? GetEntProp(resource, Prop_Send, "m_iMaxHealth", _, carrier) : health;
		strcopy(name, maxlen, "The supply carrier");
		return health > 0;
	}
	if (s_flSqSupplyDropped > 0.0)
	{
		most = RoundToCeil(SQ_SUPPLY_GROUND * 10.0);
		health = RoundToCeil(SideQuest_SupplyGroundLeft(s_flSqSupplyDropped, GetGameTime()) * 10.0);
		strcopy(name, maxlen, "The dropped supplies");
		return true;
	}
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
	strcopy(name, maxlen, "The supply run clock");
	return most > 0;
}

/** Takes the outline off the carrier and removes the briefcase and its glow (safe when nothing was made). */
void SideQuestSupply_End()
{
	int client = s_iSqSupplyUser != 0 ? GetClientOfUserId(s_iSqSupplyUser) : 0;
	SideQuestSupply_Outline(client, false);
	s_iSqSupplyUser = 0;
	s_iSqSupplyTeam = 0;
	s_flSqSupplyDropped = 0.0;
	SideQuestSupply_Remove(s_iSqSupplyGlow);
	SideQuestSupply_Remove(s_iSqSupplyCase);
	s_iSqSupplyGlow = INVALID_ENT_REFERENCE;
	s_iSqSupplyCase = INVALID_ENT_REFERENCE;
}
