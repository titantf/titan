// The dead player's revive line, the helpers' health text and TF2's revive
// prompt. Every tick each helper's HUD box (box.sp) gets the marker's health
//   Reviving Scout  40 / 75
//   Reviving Scout with 1 other merc  40 / 75
// and the dead player, whose TF2 revive screen names nobody, a text line
//   Heavy is reviving you  52%
//   Heavy and 2 more are reviving you  52%
// The dead player gets it bottom centre, in the free strip between TF2's revive
// panel and the spectator bottom bar (#1297): resource/ui/revivedialog.res puts
// the panel at ypos 285 of 480, 70 tall, with its health meter reaching 372
// (0.59 to 0.775 of the screen), and resource/ui/spectator.res starts the
// bottom bar at r70 (0.854). A helper whose client has no HUD boxes gets the
// text as a line lower centre, under TF2's hint box. Screen-height fractions,
// so the same at 16:9 and 4:3. The hold is a little over one tick, and the line
// is cleared on the tick a helper steps away (Hud_End).
//
// While a revive keeps the dead player from respawning (hold.sp) the line also
// says how to respawn at once. That is three lines with the empty one, too many
// for the strip, so it then stands above the revive panel.

#define REVIVE_HUD_X -1.0
#define REVIVE_HUD_Y 0.82
#define REVIVE_HUD_OWNER_Y 0.79
#define REVIVE_HUD_HELD_Y 0.46
#define REVIVE_HUD_HOLD 0.5

Handle g_hReviveHud = null;
/** Who has the line up, and who got it this tick. */
bool g_bHudOn[MAXPLAYERS + 1];
bool g_bHudSeen[MAXPLAYERS + 1];

/** Whole percent, rounded down so it reads 100 only when full. */
int Hud_Percent(int health, int maxHealth)
{
	if (maxHealth <= 0 || health <= 0)
	{
		return 0;
	}
	if (health >= maxHealth)
	{
		return 100;
	}
	int percent = health * 100 / maxHealth;
	return percent > 99 ? 99 : percent;
}

void Hud_Begin()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		g_bHudSeen[client] = false;
	}
	Box_Begin();
}

/** Sends the boxes, and clears the line of everyone who had it last tick and not this one. */
void Hud_End()
{
	Box_End();
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!g_bHudOn[client] || g_bHudSeen[client])
		{
			continue;
		}
		g_bHudOn[client] = false;
		if (g_hReviveHud != null && Revives_IsHuman(client))
		{
			ClearSyncHud(client, g_hReviveHud);
		}
	}
}

void Hud_Line(int client, const char[] line, float y = REVIVE_HUD_Y)
{
	if (!Revives_IsHuman(client))
	{
		return;
	}
	if (g_hReviveHud == null)
	{
		g_hReviveHud = CreateHudSynchronizer();
	}
	SetHudTextParams(REVIVE_HUD_X, y, REVIVE_HUD_HOLD, 140, 210, 255, 255, 0, 0.0, 0.0, 0.0);
	ShowSyncHudText(client, g_hReviveHud, "%s", line);
	g_bHudOn[client] = true;
	g_bHudSeen[client] = true;
}

/** Shows a revive's progress to its helpers and to the dead player. */
void Hud_Show(int owner, int marker, const int[] helpers, int helperCount, int health, int maxHealth)
{
	if (helperCount < 1)
	{
		return;
	}
	char name[MAX_NAME_LENGTH];
	char line[REVIVE_BOX_LEN];
	Titan_CleanClientName(owner, name, sizeof(name));
	int others = helperCount - 1;
	Box_Text(name, others, health, maxHealth, line, sizeof(line));
	for (int index = 0; index < helperCount; index++)
	{
		Box_Stage(helpers[index], owner, marker, line);
	}
	int percent = Hud_Percent(health, maxHealth);
	Titan_CleanClientName(helpers[0], name, sizeof(name));
	if (others > 0)
	{
		FormatEx(line, sizeof(line), "%s and %d more are reviving you  %d%%", name, others, percent);
	}
	else
	{
		FormatEx(line, sizeof(line), "%s is reviving you  %d%%", name, percent);
	}
	Hud_OwnerLine(owner, line);
}

/** The dead player's line, with the way out while their respawn waits for the revive. */
void Hud_OwnerLine(int owner, const char[] line)
{
	if (!Hold_MayChoose(owner))
	{
		Hud_Line(owner, line, REVIVE_HUD_OWNER_Y);
		return;
	}
	char text[REVIVE_BOX_LEN + 48];
	FormatEx(text, sizeof(text), "%s\n\nPress your reload key to respawn now", line);
	Hud_Line(owner, text, REVIVE_HUD_HELD_Y);
}

/** TF2's "a teammate is reviving you" prompt, once per revive (Valve sends it for the dead player). */
void Prompt_Start(int owner, int marker)
{
	if (owner < 1 || owner > MaxClients || g_bPrompted[owner])
	{
		return;
	}
	Event notify = CreateEvent("revive_player_notify", true);
	if (notify != null)
	{
		notify.SetInt("entindex", owner);
		notify.SetInt("marker_entindex", marker);
		notify.Fire();
	}
	g_bPrompted[owner] = true;
}

/** Closes the prompt: every helper stepped away, or revives turned off. */
void Prompt_Stop(int owner)
{
	if (owner < 1 || owner > MaxClients || !g_bPrompted[owner])
	{
		return;
	}
	g_bPrompted[owner] = false;
	if (!IsClientInGame(owner))
	{
		return;
	}
	Event stopped = CreateEvent("revive_player_stopped", true);
	if (stopped != null)
	{
		stopped.SetInt("entindex", owner);
		stopped.Fire();
	}
	// TF2's client closes its prompt at this event whoever it names: who is still being revived gets theirs again.
	for (int client = 1; client <= MaxClients; client++)
	{
		g_bPrompted[client] = false;
	}
}
