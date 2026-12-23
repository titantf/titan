// titan-mvm: what the Machine Attacks guide (guide.sp, #1603) puts on a player's screen: its chat
// lines and the marker at the goal.

#define GUIDE_ANNOTATION_ID 88420 // one marker per player; !spot has 88400 to 88411
#define GUIDE_HEIGHT 48.0         // the marker stands this high over the goal

static bool s_bGuideMarked[MAXPLAYERS + 1];

void Guide_Unmark(int client)
{
	s_bGuideMarked[client] = false;
}

/** What to do, or the longer text of it. */
void Guide_Say(int client, GuideStep step, bool more)
{
	char text[GUIDE_TEXT];
	if (more && GuideFile_Text(client, step.id, "more", text, sizeof(text)))
	{
		Titan_PrintToChat(client, "Hint: %s", text);
		return;
	}
	if (GuideFile_Text(client, step.id, "say", text, sizeof(text)))
	{
		Titan_PrintToChat(client, "Hint: %s", text);
		if (!more)
		{
			Titan_PrintToChat(client, "!hint shows you where. !hint off stops these hints.");
		}
	}
}

/** The goal's marker, seen through walls, for this player only. */
void Guide_Mark(int client, GuideStep step, float seconds)
{
	char text[GUIDE_TEXT];
	if (!GuideFile_Text(client, step.id, "mark", text, sizeof(text)))
	{
		strcopy(text, sizeof(text), "Go here");
	}
	Event event = CreateEvent("show_annotation", true);
	if (event == null)
	{
		return;
	}
	event.SetFloat("worldPosX", step.at[0]);
	event.SetFloat("worldPosY", step.at[1]);
	event.SetFloat("worldPosZ", step.at[2] + GUIDE_HEIGHT);
	event.SetInt("id", GUIDE_ANNOTATION_ID);
	event.SetFloat("lifetime", seconds);
	event.SetString("text", text);
	event.SetInt("visibilityBitfield", -1);
	event.SetBool("show_distance", true);
	event.SetBool("show_effect", false);
	event.SetString("play_sound", "misc/null.wav");
	event.FireToClient(client);
	event.Cancel();
	s_bGuideMarked[client] = true;
}

void Guide_HideAll()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!s_bGuideMarked[client])
		{
			continue;
		}
		s_bGuideMarked[client] = false;
		if (!Mvm_IsHuman(client))
		{
			continue;
		}
		Event event = CreateEvent("hide_annotation", true);
		if (event != null)
		{
			event.SetInt("id", GUIDE_ANNOTATION_ID);
			event.FireToClient(client);
			event.Cancel();
		}
	}
}
