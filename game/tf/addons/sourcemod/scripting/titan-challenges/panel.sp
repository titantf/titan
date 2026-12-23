// titan-challenges: side panel lines (legacy titan/panel.sp pinned-challenge
// block): the tracked campaign contracts with progress and time left, in the
// order of the player's tracked list (#748, the `tracking` section; `pinned`
// mirrors it). One that cannot progress on this map stays tracked but off the
// panel, on Manual and on Auto, until a map where it can (#1419). Drawn by
// titan-hud (optional) through TitanHud_SetPanelLine. On an Auto panel the same
// tracked challenges are offered one block each, so that titan-hud can put the
// closest to complete first. One that is not tracked never shows.

#define PANEL_OWNER "challenges"

void Panel_Refresh(int client)
{
	if (!g_bHud || !Challenges_IsHuman(client))
	{
		return;
	}
	if (GetFeatureStatus(FeatureType_Native, "TitanHud_IsPanelAuto") == FeatureStatus_Available
		&& TitanHud_IsPanelAuto(client))
	{
		TitanHud_ClearPanel(client, PANEL_OWNER);
		Panel_Offer(client);
		return;
	}
	char text[1024];
	text[0] = '\0';
	int top = -1;
	// -1 before the list is known: nothing shows, the old pins are no stand-in (#1419).
	int count = g_bApi ? TitanTracking_Count(client) : -1;
	char kind[16], id[40];
	for (int i = 0; i < count; i++)
	{
		ChallengeSlot slot;
		if (TitanTracking_At(client, i, kind, sizeof(kind), id, sizeof(id)) && StrEqual(kind, "challenge")
			&& Cache_Find(client, id, slot) != -1 && slot.local && Panel_Block(client, slot, text, sizeof(text)) && top == -1)
		{
			top = i;
		}
	}
	// A changed place leaves the old line behind: clear first.
	TitanHud_ClearPanel(client, PANEL_OWNER);
	if (top >= 0)
	{
		TitanHud_SetPanelLine(client, PANEL_OWNER, TITAN_TRACK_ORDER(top), text);
	}
}

/** Offer one tracked challenge to the Auto panel, `rank` as in the tracked list. */
static void Panel_OfferSlot(int client, ChallengeSlot slot, int rank)
{
	char text[256];
	text[0] = '\0';
	if (Panel_Block(client, slot, text, sizeof(text)))
	{
		int current = Challenges_Current(client, slot);
		int percent = slot.goal > 0 ? RoundToFloor(float(current) * 100.0 / float(slot.goal)) : 0;
		TitanHud_OfferPanelLine(client, PANEL_OWNER, slot.id, rank, percent, true, text);
	}
}

/** The Auto panel (#1419): the tracked challenges that can progress here. */
static void Panel_Offer(int client)
{
	ChallengeSlot slot;
	int count = g_bApi ? TitanTracking_Count(client) : -1;
	char kind[16], id[40];
	for (int i = 0; i < count; i++)
	{
		if (TitanTracking_At(client, i, kind, sizeof(kind), id, sizeof(id)) && StrEqual(kind, "challenge")
			&& Cache_Find(client, id, slot) != -1 && slot.local)
		{
			Panel_OfferSlot(client, slot, i);
		}
	}
}

/** Append the block of one challenge that is still running. */
static bool Panel_Block(int client, ChallengeSlot slot, char[] text, int maxlen)
{
	char progress[16], goal[16], left[32];
	int now = g_bApi ? TitanAPI_Now() : GetTime();
	Objective_Number(Challenges_Current(client, slot), progress, sizeof(progress));
	Objective_Number(slot.goal, goal, sizeof(goal));
	if (slot.expiresAt > 0 && slot.expiresAt > now)
	{
		Objective_TimeToString(slot.expiresAt - now, left, sizeof(left));
		Format(text, maxlen, "%s%s\n%s/%s\n(%s)\n \n", text, slot.name, progress, goal, left);
		return true;
	}
	if (slot.expiresAt == 0)
	{
		Format(text, maxlen, "%s%s\n%s/%s\n \n", text, slot.name, progress, goal);
		return true;
	}
	return false;
}
