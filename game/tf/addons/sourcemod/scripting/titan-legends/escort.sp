// titan-legends: the healer escort in game (#1002). The poll (`GET /legends`)
// gives each legend its `escort` ({name, hp, maxHp}, or null once it is dead
// or before it joined); its health is the community's, the fold takes it down.
// - Robot servers: while the legend's robot is up and the escort's hp is above
//   0, one robot of the legend's side (a normal one: no giant, buster, bomb
//   carrier or engineer; a Medic first) becomes the escort, as spawn.sp
//   promotes a wave robot: Medic class, the Medic robot model,
//   ESCORT_ROBOT_HEALTH health, the escort's name, next to the legend. It
//   follows the legend and holds its medigun on it (OnPlayerRunCmd); while
//   the beam is on (or it is in medigun range) the legend gets
//   ESCORT_HEAL_SHARE of its robot health a second (TF2's own heals are
//   blocked on legends, fight-rules.sp). One escort robot per legend life.
// - Normal servers: no robot, the chat lines only.
// - A legend from an egg has a fight of its own: no escort (#3727).
// Chat: a line when it joins, "Legends | <name> is down!" when its robot is
// killed or its hp reaches 0. It goes when its hp reaches 0 or the legend
// falls (beaten, killed, gone). The SourceMod log has
//   escort spawned Legend I · Name (Field Medic)
//   escort killed Legend I · Name (Field Medic): <why>

#define ESCORT_TICK          1.0
#define ESCORT_ROBOT_HEALTH  1500
#define ESCORT_HEAL_SHARE    0.005
#define ESCORT_HEAL_RANGE    450.0
#define ESCORT_FOLLOW_UNITS  180.0
#define ESCORT_TELEPORT      1200.0
#define ESCORT_NAME_MAX      64

/* The escort of each legend of the last poll (index of g_Legends). */
static char s_sPollName[LEGENDS_MAX][ESCORT_NAME_MAX];
static int s_iPollHp[LEGENDS_MAX];
static int s_iPollMaxHp[LEGENDS_MAX];

/* Each legend slot out: whose escort (the legend's userid), its robot, its state. */
static int s_iOwner[MAX_LEGENDS_ACTIVE];
static int s_iEscortUserId[MAX_LEGENDS_ACTIVE];
static bool s_bJoined[MAX_LEGENDS_ACTIVE];
static bool s_bSpent[MAX_LEGENDS_ACTIVE];
static char s_sName[MAX_LEGENDS_ACTIVE][ESCORT_NAME_MAX];
/** "Legend I · Name" of the legend the escort belongs to, for the log once the slot is free. */
static char s_sTitle[MAX_LEGENDS_ACTIVE][128];
static char s_sOriginalName[MAX_LEGENDS_ACTIVE][MAX_NAME_LENGTH];

/** The client is (or was) an escort robot: OnPlayerRunCmd checks its slot. */
static bool s_bIsEscort[MAXPLAYERS + 1];

void Escort_Init()
{
	HookEvent("player_death", Escort_OnPlayerDeath);
	CreateTimer(ESCORT_TICK, Timer_Escort, _, TIMER_REPEAT);
}

/** poll.sp: the escort of `row`, the legend at `index` of the poll. */
void Escort_Read(int index, JSONObject row)
{
	s_sPollName[index][0] = '\0';
	s_iPollHp[index] = 0;
	s_iPollMaxHp[index] = 0;
	if (!row.HasKey("escort") || row.IsNull("escort"))
	{
		return;
	}
	JSONObject escort = view_as<JSONObject>(row.Get("escort"));
	if (escort == null)
	{
		return;
	}
	if (escort.HasKey("name") && !escort.IsNull("name"))
	{
		escort.GetString("name", s_sPollName[index], sizeof(s_sPollName[]));
		TitanAPI_SanitizeRemoteText(s_sPollName[index], sizeof(s_sPollName[]));
	}
	if (escort.HasKey("hp") && !escort.IsNull("hp"))
	{
		s_iPollHp[index] = escort.GetInt("hp");
	}
	if (escort.HasKey("maxHp") && !escort.IsNull("maxHp"))
	{
		s_iPollMaxHp[index] = escort.GetInt("maxHp");
	}
	delete escort;
}

/** The living escort of legend `id` in the last poll; false when it has none. */
static bool Escort_Alive(const char[] id, char[] name, int maxlen, int &hp, int &maxHp)
{
	int index = Poll_Find(id);
	if (index == -1 || s_iPollHp[index] <= 0 || s_sPollName[index][0] == '\0')
	{
		return false;
	}
	strcopy(name, maxlen, s_sPollName[index]);
	hp = s_iPollHp[index];
	maxHp = s_iPollMaxHp[index];
	return true;
}

/** The slot whose escort robot is `client`, -1 when none. */
static int Escort_SlotOf(int client)
{
	int userid = GetClientUserId(client);
	for (int slot = 0; slot < MAX_LEGENDS_ACTIVE; slot++)
	{
		if (s_iEscortUserId[slot] != 0 && s_iEscortUserId[slot] == userid)
		{
			return slot;
		}
	}
	return -1;
}

public Action Timer_Escort(Handle timer)
{
	for (int slot = 0; slot < MAX_LEGENDS_ACTIVE; slot++)
	{
		Escort_Tick(slot);
	}
	return Plugin_Continue;
}

static void Escort_Tick(int slot)
{
	int legend = g_iBoss[slot];
	int owner = legend != 0 ? g_iBossUserId[slot] : 0;
	if (s_iOwner[slot] != 0 && s_iOwner[slot] != owner)
	{
		Escort_Despawn(slot, "the legend fell", false);
		s_iOwner[slot] = 0;
	}
	if (legend == 0 || !IsClientInGame(legend) || !Legends_ReportsPool(slot))
	{
		return;
	}
	if (s_iOwner[slot] == 0)
	{
		s_iOwner[slot] = owner;
		s_bJoined[slot] = false;
		s_bSpent[slot] = false;
		s_iEscortUserId[slot] = 0;
		Legends_Title(g_Boss[slot], s_sTitle[slot], sizeof(s_sTitle[]));
	}
	if (s_bSpent[slot])
	{
		return;
	}
	int hp, maxHp;
	if (!Escort_Alive(g_Boss[slot].id, s_sName[slot], sizeof(s_sName[]), hp, maxHp))
	{
		if (s_bJoined[slot])
		{
			Escort_Despawn(slot, "its health reached 0", true);
			s_bSpent[slot] = true;
		}
		return;
	}
	if (!g_bRobotServer)
	{
		if (!s_bJoined[slot])
		{
			s_bJoined[slot] = true;
			Escort_ChatJoined(slot, hp, maxHp, false);
			char detail[96];
			FormatEx(detail, sizeof(detail), ": %d/%d hp, normal server, chat only", hp, maxHp);
			Escort_Log(slot, "joined", detail);
		}
		return;
	}
	if (s_iEscortUserId[slot] != 0)
	{
		Escort_Keep(slot, legend);
		return;
	}
	if (!IsPlayerAlive(legend))
	{
		return;
	}
	int bot = Escort_PickBot(GetClientTeam(legend));
	if (bot != 0)
	{
		Escort_Spawn(slot, bot, legend, hp, maxHp);
	}
}

/** One SourceMod log line about the escort of `slot`: "escort <what> Legend I · Name (Field Medic)<detail>". */
static void Escort_Log(int slot, const char[] what, const char[] detail)
{
	LogMessage("escort %s %s (%s)%s", what, s_sTitle[slot], s_sName[slot], detail);
}

/** A robot of `team` that can be the escort: a normal one, a Medic first; 0 when none. */
static int Escort_PickBot(int team)
{
	int pick = 0;
	char text[PLATFORM_MAX_PATH];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsClientInGame(client) || !IsFakeClient(client) || !IsPlayerAlive(client) || GetClientTeam(client) != team
			|| Legends_IsLegend(client) || Escort_SlotOf(client) != -1)
		{
			continue;
		}
		TFClassType cls = TF2_GetPlayerClass(client);
		if (cls == TFClass_Engineer || GetEntProp(client, Prop_Send, "m_bIsMiniBoss") != 0
			|| GetEntPropEnt(client, Prop_Send, "m_hItem") != -1)
		{
			continue;
		}
		GetClientModel(client, text, sizeof(text));
		if (StrContains(text, "buster", false) != -1)
		{
			continue;
		}
		GetClientName(client, text, sizeof(text));
		if (StrContains(text, "buster", false) != -1)
		{
			continue;
		}
		if (cls == TFClass_Medic)
		{
			return client;
		}
		if (pick == 0)
		{
			pick = client;
		}
	}
	return pick;
}

/** `bot` becomes the escort of the legend of `slot`, next to it. */
static void Escort_Spawn(int slot, int bot, int legend, int hp, int maxHp)
{
	s_iEscortUserId[slot] = GetClientUserId(bot);
	s_bIsEscort[bot] = true;
	s_bJoined[slot] = true;
	if (TF2_GetPlayerClass(bot) != TFClass_Medic)
	{
		TF2_SetPlayerClass(bot, TFClass_Medic, false, true);
		TF2_RegeneratePlayer(bot);
	}
	int health = Legends_ClassBaseHealth(view_as<int>(TFClass_Medic));
	if (g_bAttrib)
	{
		TF2Attrib_RemoveAll(bot);
		TF2Attrib_SetByDefIndex(bot, 26, float(ESCORT_ROBOT_HEALTH - health));
		TF2Attrib_SetByDefIndex(bot, 400, 1.0); // cannot pick up the intelligence, as its legend (#4049)
		health = ESCORT_ROBOT_HEALTH;
	}
	char model[PLATFORM_MAX_PATH];
	if (Legends_RobotModel(view_as<int>(TFClass_Medic), model, sizeof(model)))
	{
		PrecacheModel(model);
		SetVariantString(model);
		AcceptEntityInput(bot, "SetCustomModel");
		SetEntProp(bot, Prop_Send, "m_bUseClassAnimations", 1);
	}
	SetEntityHealth(bot, health);
	GetClientName(bot, s_sOriginalName[slot], sizeof(s_sOriginalName[]));
	SetClientName(bot, s_sName[slot]);
	float pos[3];
	GetClientAbsOrigin(legend, pos);
	pos[2] += 8.0;
	TeleportEntity(bot, pos, NULL_VECTOR, view_as<float>({ 0.0, 0.0, 0.0 }));
	TF2_RemoveCondition(bot, TFCond_UberchargedHidden); // no spawn room shield out in the field
	Titan_SwitchToSlot(bot, 1);
	Escort_ChatJoined(slot, hp, maxHp, true);
	char detail[96];
	FormatEx(detail, sizeof(detail), ": %d/%d hp, robot #%d", hp, maxHp, s_iEscortUserId[slot]);
	Escort_Log(slot, "spawned", detail);
}

/** Each tick: the escort robot keeps up with the legend, holds its medigun and heals it. */
static void Escort_Keep(int slot, int legend)
{
	int bot = GetClientOfUserId(s_iEscortUserId[slot]);
	if (bot == 0 || !IsClientInGame(bot) || !IsPlayerAlive(bot) || Legends_IsLegend(bot))
	{
		// Left the server or became a legend itself: this legend life has no escort robot any more.
		Escort_Release(slot, bot);
		s_bSpent[slot] = true;
		return;
	}
	if (!IsPlayerAlive(legend))
	{
		return;
	}
	float from[3], to[3];
	GetClientAbsOrigin(bot, from);
	GetClientAbsOrigin(legend, to);
	float distance = GetVectorDistance(from, to);
	if (distance > ESCORT_TELEPORT)
	{
		to[2] += 8.0;
		TeleportEntity(bot, to, NULL_VECTOR, view_as<float>({ 0.0, 0.0, 0.0 }));
		distance = 0.0;
	}
	int medigun = GetPlayerWeaponSlot(bot, 1);
	if (medigun > MaxClients && GetEntPropEnt(bot, Prop_Send, "m_hActiveWeapon") != medigun)
	{
		Titan_SwitchToSlot(bot, 1);
	}
	bool beam = medigun > MaxClients && HasEntProp(medigun, Prop_Send, "m_hHealingTarget")
		&& GetEntPropEnt(medigun, Prop_Send, "m_hHealingTarget") == legend;
	int health = GetClientHealth(legend);
	int maxHealth = g_iBossRobotHealth[slot];
	if ((beam || distance <= ESCORT_HEAL_RANGE) && health > 0 && health < maxHealth)
	{
		health += RoundToCeil(float(maxHealth) * ESCORT_HEAL_SHARE);
		if (health > maxHealth)
		{
			health = maxHealth;
		}
		SetEntityHealth(legend, health);
		g_iBossLastHealth[slot] = health;
		BossBar_Update(legend);
	}
}

/** The escort robot follows the legend and holds its medigun beam on it. */
public Action OnPlayerRunCmd(int client, int &buttons, int &impulse, float vel[3], float angles[3], int &weapon)
{
	if (!s_bIsEscort[client])
	{
		return Hunt_RunCmd(client, buttons, vel, angles); // a neutral robot hunts players (#1960)
	}
	int slot = Escort_SlotOf(client);
	if (slot == -1)
	{
		s_bIsEscort[client] = false;
		return Plugin_Continue;
	}
	int legend = g_iBoss[slot];
	if (legend == 0 || !IsPlayerAlive(client) || !IsClientInGame(legend) || !IsPlayerAlive(legend))
	{
		return Plugin_Continue;
	}
	float eye[3], target[3], dir[3];
	GetClientEyePosition(client, eye);
	GetClientAbsOrigin(legend, target);
	target[2] += 50.0 * GetEntPropFloat(legend, Prop_Send, "m_flModelScale");
	MakeVectorFromPoints(eye, target, dir);
	float distance = GetVectorLength(dir);
	GetVectorAngles(dir, angles);
	TeleportEntity(client, NULL_VECTOR, angles, NULL_VECTOR);
	int medigun = GetPlayerWeaponSlot(client, 1);
	if (medigun > MaxClients && GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon") != medigun)
	{
		weapon = medigun;
	}
	if (distance <= ESCORT_HEAL_RANGE)
	{
		buttons |= IN_ATTACK;
	}
	vel[0] = distance > ESCORT_FOLLOW_UNITS ? 450.0 : 0.0;
	vel[1] = 0.0;
	return Plugin_Changed;
}

public void Escort_OnPlayerDeath(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client == 0 || !s_bIsEscort[client])
	{
		return;
	}
	int slot = Escort_SlotOf(client);
	if (slot == -1)
	{
		return;
	}
	PrintToChatAll(TITAN_LEGENDS_TAG ... "%s is down!", s_sName[slot]);
	Escort_Log(slot, "killed", ": its robot was killed");
	Escort_Release(slot, client);
	s_bSpent[slot] = true;
}

/**
 * The escort of `slot` goes: its robot is killed (after it is given back its
 * name and attributes). `down`: print "<name> is down!" (its health reached 0).
 */
static void Escort_Despawn(int slot, const char[] why, bool down)
{
	int bot = s_iEscortUserId[slot] != 0 ? GetClientOfUserId(s_iEscortUserId[slot]) : 0;
	bool hadRobot = s_iEscortUserId[slot] != 0;
	if (down && s_bJoined[slot])
	{
		PrintToChatAll(TITAN_LEGENDS_TAG ... "%s is down!", s_sName[slot]);
	}
	if (hadRobot || down)
	{
		char detail[96];
		FormatEx(detail, sizeof(detail), ": %s", why);
		Escort_Log(slot, "killed", detail);
	}
	Escort_Release(slot, bot);
	if (bot != 0 && IsClientInGame(bot) && IsPlayerAlive(bot))
	{
		ForcePlayerSuicide(bot);
	}
	s_bJoined[slot] = false;
}

/** Forget the escort robot of `slot`; `bot` (0 when gone) gets its name and attributes back. */
static void Escort_Release(int slot, int bot)
{
	s_iEscortUserId[slot] = 0;
	if (bot == 0 || !IsClientInGame(bot))
	{
		s_sOriginalName[slot][0] = '\0';
		return;
	}
	s_bIsEscort[bot] = false;
	if (Legends_IsLegend(bot))
	{
		s_sOriginalName[slot][0] = '\0';
		return; // spawn.sp made it a legend: it keeps what it has now
	}
	if (g_bAttrib)
	{
		TF2Attrib_RemoveAll(bot);
	}
	if (s_sOriginalName[slot][0] != '\0')
	{
		SetClientName(bot, s_sOriginalName[slot]);
	}
	s_sOriginalName[slot][0] = '\0';
}

/** "Legends | Field Medic, the healer escort of Legend I · Name, has joined ..." */
static void Escort_ChatJoined(int slot, int hp, int maxHp, bool robot)
{
	char color[8], title[128], health[16], maxText[16];
	Legends_TeamColor(g_Boss[slot], color, sizeof(color));
	Legends_Title(g_Boss[slot], title, sizeof(title));
	Titan_FormatNumber(hp, health, sizeof(health));
	Titan_FormatNumber(maxHp, maxText, sizeof(maxText));
	if (robot)
	{
		PrintToChatAll(TITAN_LEGENDS_TAG ... "\x07%s%s" ... TITAN_TAG_TEXT_COLOR ... ", the healer escort of \x07%s%s" ... TITAN_TAG_TEXT_COLOR ... ", has joined the wave! Kill the Medic to stop its heals (%s / %s HP across the servers).",
			color, s_sName[slot], color, title, health, maxText);
	}
	else
	{
		PrintToChatAll(TITAN_LEGENDS_TAG ... "\x07%s%s" ... TITAN_TAG_TEXT_COLOR ... ", the healer escort of \x07%s%s" ... TITAN_TAG_TEXT_COLOR ... ", heals it from afar (%s / %s HP across the servers).",
			color, s_sName[slot], color, title, health, maxText);
	}
}
