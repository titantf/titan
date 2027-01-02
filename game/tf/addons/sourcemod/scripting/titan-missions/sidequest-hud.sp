// titan-missions: what players see of a side quest (#865). A side quest is a
// team contract (#1251): the side panel (#748) shows it in the goal contract's
// layout (panel.sp, #1588), next to the player's own contract, and has no
// separate on-screen text (owner add-on to #1251). Every panel and
// marker text is key hint safe (#1307). Markers are TF2 annotations over the Civilian,
// the Engineers, the zone and the targets, and chat lines name the
// contributors with their styled names (#747). The objective's health is also
// on TF2's boss bar (sidequest-bossbar.sp, #1092). On MvM the last robots of a
// wave get a marker for RED (sidequest-last-robots.sp, #1094). titan_sidequests_markers 0 turns every
// marker off; a player with mission progress off sees none. A contract both
// teams play for says so in its objective and shows both teams' scores ("RED
// 12 s / BLU 7 s"), with its name in gold instead of one team's colour.

#include <titan/common/utf8>

#define SQ_HUD_OWNER "sidequests"
#define SQ_HUD_ORDER 11
#define SQ_ANNOTATION_ID 8650     // + 0..2 NPCs, + 3 zone, + 10.. targets, + 30.. last robots
#define SQ_ANNOTATION_TARGETS 8
#define SQ_ANNOTATION_ROBOTS 30
#define SQ_LAST_ROBOTS_MAX 8
#define SQ_HUD_OBJECTIVE_LEN 128  // "Both teams: " and the goal
#define SQ_MVM_CLASS_NORMAL 1     // TF2's wave icon flag of robots the wave needs killed

ConVar g_cvSqHudMarkers;
ConVar g_cvSqHudLastRobots;
int g_iSqHudRobots;               // last robot markers shown at the last refresh

/** The settings; called once from the plugin start. */
void SideQuestHud_Init()
{
	g_cvSqHudMarkers = CreateConVar("titan_sidequests_markers", "1", "Team contract markers over the objective, the zone ring and the MvM last robot markers (1 on, 0 off; chat and the side panel stay).", _, true, 0.0, true, 1.0);
	g_cvSqHudLastRobots = CreateConVar("titan_sidequests_last_robots", "3", "MvM, not on Machine Attacks: mark each robot for RED when this many or fewer are left in the wave (0 off).", _, true, 0.0, true, 8.0);
}

void SideQuestHud_OnMapStart()
{
	PrecacheSound(SQ_SOUND_START, true);
	PrecacheSound(SQ_SOUND_WIN, true);
	PrecacheSound(SQ_SOUND_FAIL, true);
	g_iSqHudRobots = 0;
	CreateTimer(2.0, SideQuestHud_RobotsTimer, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

/** Markers on for this server (titan_sidequests_markers). */
bool SideQuestHud_MarkersOn()
{
	return g_cvSqHudMarkers == null || g_cvSqHudMarkers.BoolValue;
}

/** "RED TEAM CONTRACT" in the team colour, for chat (#1251); "TEAM CONTRACT" in gold when both teams play for it (#1588). */
void SideQuestHud_Tag(char[] out, int maxlen)
{
	if (g_bSqRace || g_iSqKind == SQ_KIND_SIMON || SideQuest_IsAskKind(g_iSqKind))
	{
		FormatEx(out, maxlen, "%sTEAM CONTRACT\x01", QL_COLOR_MYTHIC);
		return;
	}
	char color[16];
	char label[8];
	SideQuest_TeamColor(g_iSqTeam, color, sizeof(color));
	SideQuest_TeamLabel(g_iSqTeam, label, sizeof(label));
	FormatEx(out, maxlen, "%s%s TEAM CONTRACT\x01", color, label);
}

void SideQuestHud_Sound(const char[] sound)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (QL_IsHuman(client) && g_bMissions[client])
		{
			EmitSoundToClient(client, sound);
		}
	}
}

/** The objective; when both teams play for it, it says so ("Both teams: capture the marked control point first; ..."). */
static void SideQuestHud_Objective(char[] out, int maxlen)
{
	int from = strncmp(g_sSqGoal, "Race: ", 6) == 0 ? 6 : 0;
	if (!g_bSqRace)
	{
		strcopy(out, maxlen, g_sSqGoal);
	}
	else if (strncmp(g_sSqGoal[from], "both teams", 10, false) == 0)
	{
		strcopy(out, maxlen, g_sSqGoal[from]);
		out[0] = CharToUpper(out[0]);
	}
	else
	{
		FormatEx(out, maxlen, "Both teams: %s", g_sSqGoal[from]);
	}
}

/** The objective for the side panel, where "Both teams" is a line of its own (panel-pure.sp). */
static void SideQuestHud_PanelObjective(char[] out, int maxlen)
{
	int from = strncmp(g_sSqGoal, "Race: ", 6) == 0 ? 6 : 0;
	if (g_bSqRace && strncmp(g_sSqGoal[from], "both teams ", 11, false) == 0)
	{
		from += 11;
	}
	strcopy(out, maxlen, g_sSqGoal[from]);
	out[0] = CharToUpper(out[0]);
}

/** The running kind puts a marker on something. */
static bool SideQuestHud_HasMarker()
{
	return g_iSqKind != SQ_KIND_CRITS && g_iSqKind != SQ_KIND_WAGER && g_iSqKind != SQ_KIND_SIMON && !SideQuest_IsAskKind(g_iSqKind);
}

/** The start call-out with the reward: chat for everyone, the sound for players with mission announcements on. */
void SideQuestHud_Announce()
{
	char tag[48];
	char clock[16];
	char reward[48];
	char goal[SQ_HUD_OBJECTIVE_LEN];
	SideQuestHud_Tag(tag, sizeof(tag));
	SideQuestHud_Objective(goal, sizeof(goal));
	// Said here, not in the side panel (#6868).
	Contract_RewardText(g_sSqKindIds[g_iSqKind], reward, sizeof(reward));
	if (g_iSqKind == SQ_KIND_NOUPGRADES)
	{
		Titan_PrintPlainAll("%s: %s%s\x01. Lasts one wave. A refund or respec is fine. Reward: %s.", tag, QL_COLOR_MYTHIC, goal, reward);
		SideQuestHud_Sound(SQ_SOUND_START);
		return;
	}
	SideQuest_FormatClock(g_iSqSeconds, clock, sizeof(clock));
	Titan_PrintPlainAll("%s: %s%s\x01. %s on the clock. Reward: %s. %s", tag, QL_COLOR_MYTHIC, goal, clock, reward,
		!SideQuestHud_HasMarker() ? "Go!" : (SideQuestHud_MarkersOn() ? "Follow the marker." : ""));
	SideQuestHud_Sound(SQ_SOUND_START);
}

/** A won contract with a point sounds like a captured point (#1570), any other plays the win sound. */
static void SideQuestHud_WonSound()
{
	if (!SideQuestPoint_Finish(true))
	{
		SideQuestHud_Sound(SQ_SOUND_WIN);
	}
}

/** The end of a contract that was called off (#1957). */
void SideQuestHud_AnnounceOff(const char[] why)
{
	char tag[48];
	SideQuestHud_Tag(tag, sizeof(tag));
	Titan_PrintPlainAll("%s called off: %s. It counts as a loss for nobody.", tag, why);
	SideQuestHud_Sound(SQ_SOUND_LOW);
}

/**
 * The end line. Won: the contributors by styled name (the first two, then a
 * count); a race names the winning team and both scores first. Failed: `why`.
 */
void SideQuestHud_AnnounceEnd(bool won, const char[] why, const int[] contributors, int count)
{
	char tag[48];
	char head[128];
	SideQuestHud_Tag(tag, sizeof(tag));
	if (!won)
	{
		Titan_PrintPlainAll("%s failed: %s. No reward this time.", tag, why);
		if (!SideQuestPoint_Finish(false))
		{
			SideQuestHud_Sound(SQ_SOUND_FAIL);
		}
		return;
	}
	if (g_bSqRace)
	{
		char color[16];
		char label[8];
		char score[SQ_KILLS_RESULT_LEN];
		SideQuest_TeamColor(g_iSqTeam, color, sizeof(color));
		SideQuest_TeamLabel(g_iSqTeam, label, sizeof(label));
		SideQuestRace_Score(score, sizeof(score));
		FormatEx(head, sizeof(head), "%s%s\x01 wins the %s (%s)!", color, label, tag, score);
	}
	else
	{
		FormatEx(head, sizeof(head), "%s complete!", tag);
	}
	if (count == 0)
	{
		if (g_bSqRace)
		{
			Titan_PrintPlainAll("%s Nobody on the team is here to take the reward.", head);
		}
		else
		{
			Titan_PrintPlainAll("%s complete: %s, but nobody on the team helped.", tag, g_sSqGoal);
		}
		SideQuestHud_WonSound();
		return;
	}
	if (g_bContractForced)
	{
		Titan_PrintPlainAll("%s This was a staff test, so it gives no reward.", head);
		SideQuestHud_WonSound();
		return;
	}
	char first[TITAN_CHAT_NAME_BYTES];
	char second[TITAN_CHAT_NAME_BYTES];
	QL_FormatName(contributors[0], first, sizeof(first));
	if (count == 1)
	{
		Titan_PrintNamed(0, "%s %s\x01 earns the reward.", head, first);
	}
	else
	{
		QL_FormatName(contributors[1], second, sizeof(second));
		if (count == 2)
		{
			Titan_PrintNamed(0, "%s %s\x01 and %s\x01 earn the reward.", head, first, second);
		}
		else
		{
			Titan_PrintNamed(0, "%s %s\x01, %s\x01 and %d more earn the reward.", head, first, second, count - 2);
		}
	}
	SideQuestHud_WonSound();
}

/** The kind's title as a contract name: "DEFUSE THE BOMB" reads "Defuse the Bomb". */
void SideQuestHud_Title(int kind, char[] out, int maxlen)
{
	strcopy(out, maxlen, g_sSqKindTitles[kind]);
	for (int i = 1; out[i] != '\0'; i++)
	{
		if (out[i - 1] != ' ')
		{
			out[i] = CharToLower(out[i]);
		}
	}
	ReplaceString(out, maxlen, " The ", " the ");
	ReplaceString(out, maxlen, " And ", " and ");
	ReplaceString(out, maxlen, "Titan.tf", "Titan.TF");
}

/** The name of the contract that runs now (contract.sp). */
void SideQuestHud_RunningTitle(char[] out, int maxlen)
{
	SideQuestHud_Title(g_iSqKind, out, maxlen);
}

/**
 * Every tick: the team contract's block in the side panel for everyone with
 * mission stats on, in the goal contract's layout (TeamPanel_Build, #1588):
 * time left, then the objective on short lines, the goal with the
 * player count and the progress, each with an empty line around it. A contract both teams play for shows both
 * scores ("RED 12 s / BLU 7 s", in `status`). There is no separate on-screen
 * text: the side panel is the only place it shows (owner, #1251), so without
 * titan-hud players get the chat lines and markers only.
 */
void SideQuestHud_Tick(const char[] status)
{
	if (!g_bHud)
	{
		return;
	}
	char clock[16] = "";
	char when[24] = "";
	char players[24] = "";
	char objective[SQ_HUD_OBJECTIVE_LEN] = "";
	char lines[SQ_HUD_OBJECTIVE_LEN + 8] = "";
	char goal[64] = "";
	char block[512] = "";
	static char logged[SQ_RUN_KEY_LEN];
	if (g_iSqKind == SQ_KIND_NOUPGRADES)
	{
		strcopy(when, sizeof(when), "This wave"); // not on a clock
	}
	else
	{
		SideQuest_FormatClock(SideQuest_Left(), clock, sizeof(clock));
		FormatEx(when, sizeof(when), "%s left", clock);
	}
	SideQuestHud_PanelObjective(objective, sizeof(objective));
	Titan_Wrap(objective, lines, sizeof(lines), TEAM_PANEL_WRAP, 4);
	Scale_PlayersLabel(g_bSqRace || g_bSqCoop || SideQuest_IsAskKind(g_iSqKind) ? SideQuest_CountPlaying() : SideQuest_CountTeam(g_iSqTeam), players, sizeof(players));
	SideQuest_GoalLine(g_iSqKind, g_flSqGoal, g_bSqRace, players, goal, sizeof(goal));
	TeamPanel_Build(block, sizeof(block), when, g_bSqRace, lines, goal, status);
	if (!StrEqual(logged, g_sSqRunKey))
	{
		strcopy(logged, sizeof(logged), g_sSqRunKey);
		TeamPanel_Log(g_sSqKindIds[g_iSqKind], block);
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!QL_IsHuman(client))
		{
			continue;
		}
		if (g_bStats[client])
		{
			TitanHud_SetPanelLine(client, SQ_HUD_OWNER, SQ_HUD_ORDER, block);
		}
		else
		{
			TitanHud_ClearPanel(client, SQ_HUD_OWNER);
		}
	}
}

void SideQuestHud_Clear()
{
	SideQuestBar_Clear();
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!QL_IsHuman(client))
		{
			continue;
		}
		if (g_bHud)
		{
			TitanHud_ClearPanel(client, SQ_HUD_OWNER);
		}
	}
	for (int id = 0; id < 10 + SQ_ANNOTATION_TARGETS; id++)
	{
		SideQuestHud_Hide(SQ_ANNOTATION_ID + id);
	}
}

/** A human with mission progress on, on `team` (RED or BLU), or on either playing team when `team` is 0. */
static bool SideQuestHud_Sees(int client, int team)
{
	if (!QL_IsHuman(client) || !g_bProgress[client])
	{
		return false;
	}
	int on = GetClientTeam(client);
	return team == 0 ? (on == view_as<int>(TFTeam_Red) || on == view_as<int>(TFTeam_Blue)) : on == team;
}

/**
 * Fires one annotation over `follow` (an entity), or at `pos` when `follow`
 * is 0, to the players SideQuestHud_Sees picks for `team`. The event has no
 * colour: TF2 draws every annotation in the viewer's own team colour (the
 * teambg_2 / teambg_3 images of AnnotationsPanelCallout.res), so a marker
 * shows in its team's colour only by going to that team alone (#1275).
 * visibilityBitfield names the same players (the client tests
 * 1 << entindex, which wraps past 31), so the client drops it for anyone else.
 */
static void SideQuestHud_Annotate(int id, int follow, const float pos[3], const char[] text, int team)
{
	Event event = CreateEvent("show_annotation", true);
	if (event == null)
	{
		return;
	}
	int bits = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (SideQuestHud_Sees(client, team))
		{
			bits |= 1 << (client & 31);
		}
	}
	// The client reads %...% in annotation text as a key bind and prints
	// "< NOT BOUND >" for anything else, so "45%" is spelt out (#1283); a
	// stray "%" or half a character draws a random glyph (#1307).
	char shown[192] = "";
	strcopy(shown, sizeof(shown), text);
	Titan_HintSafe(shown, sizeof(shown));
	event.SetFloat("worldPosX", pos[0]);
	event.SetFloat("worldPosY", pos[1]);
	event.SetFloat("worldPosZ", pos[2] + 72.0);
	event.SetInt("id", id);
	event.SetInt("follow_entindex", follow);
	event.SetFloat("lifetime", 2.6);
	event.SetString("text", shown);
	event.SetInt("visibilityBitfield", bits);
	event.SetBool("show_distance", true);
	event.SetBool("show_effect", false);
	event.SetString("play_sound", "misc/null.wav");
	for (int client = 1; client <= MaxClients; client++)
	{
		if (SideQuestHud_Sees(client, team))
		{
			event.FireToClient(client);
		}
	}
	event.Cancel();
}

/**
 * The team a marker belongs to (#1275): the contract's own team; in a race,
 * the team its text starts with ("RED drop-off", "BLU King: 120 HP",
 * "RED carrier"), else 0 for both teams (the hot zone, the cart, the case,
 * the pickups).
 */
static int SideQuestHud_MarkTeam(const char[] text)
{
	if (!g_bSqRace)
	{
		return g_iSqTeam == view_as<int>(TFTeam_Red) || g_iSqTeam == view_as<int>(TFTeam_Blue) ? g_iSqTeam : 0;
	}
	if (strncmp(text, "RED ", 4) == 0)
	{
		return view_as<int>(TFTeam_Red);
	}
	if (strncmp(text, "BLU ", 4) == 0)
	{
		return view_as<int>(TFTeam_Blue);
	}
	return 0;
}

/**
 * A team contract marker over `follow` (an entity), or at `pos` when
 * `follow` is 0, while markers are on, for the team it belongs to only.
 */
void SideQuestHud_Mark(int id, int follow, const float pos[3], const char[] text)
{
	if (SideQuestHud_MarkersOn())
	{
		SideQuestHud_Annotate(id, follow, pos, text, SideQuestHud_MarkTeam(text));
	}
}

/** A marker for `team` only, whatever its text says (target elimination shows each team its own). */
void SideQuestHud_MarkFor(int id, int follow, const float pos[3], const char[] text, int team)
{
	if (SideQuestHud_MarkersOn())
	{
		SideQuestHud_Annotate(id, follow, pos, text, team);
	}
}

void SideQuestHud_Hide(int id)
{
	Event event = CreateEvent("hide_annotation");
	if (event == null)
	{
		return;
	}
	event.SetInt("id", id);
	event.Fire();
}
