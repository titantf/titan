// titan-mvm: what the Machine Attacks guide (guide.sp, #1603) puts on a player's screen: its chat
// lines and the markers at the goal, seen through walls. A step with several places (`spots` in the
// guide file) has a marker at each place that is open now: the control that is next, the parts
// nobody picked up yet. The markers follow when that changes, and stay until the step is done.
// A step about robots (`alive`) has them on the robots that live now (guide-live.sp, #7009).

#include "guide-live.sp"
#include "guide-route.sp"

#define GUIDE_ANNOTATION_ID 88420   // to 88435: one per place, the last for `at`; !spot has 88400 to 88411
#define GUIDE_HEIGHT 16.0           // the marker points this high over the place
#define GUIDE_FIND_WAIT 5.0         // seconds between two looks for a place that is not there yet

static GuideSpot s_Spots[GUIDE_SPOTS];
static int s_iSpotCount;
static int s_iSpotPlaces;               // the places of the file; the rest of s_iSpotCount is for the step's robots
static int s_iSpotAlive;                // those robots, GUIDE_ALIVE_*
static float s_fLiveDraw;
static int s_iSpotRef[GUIDE_SPOTS];     // 0: not found yet
static bool s_bSpotUsed[GUIDE_SPOTS];
static int s_iSpotOpen;                 // the places to mark, one bit each; bit GUIDE_SPOTS is `at`
static float s_fSpotFind;
static float s_vSpotAt[3];              // `at` of the step
static char s_sSpotStep[48];

static int s_iGuideMarked[MAXPLAYERS + 1];   // the places this player has a marker at, as above
static float s_fGuideMarked[MAXPLAYERS + 1]; // until when

void Guide_Unmark(int client)
{
	s_iGuideMarked[client] = 0;
	s_fGuideMarked[client] = 0.0;
}

/** One text of the step (`say`, or `more` with what to do exactly). */
void Guide_Say(int client, GuideStep step, bool more)
{
	char text[GUIDE_TEXT];
	if (step.alive != GUIDE_ALIVE_NONE && Guide_LiveCount() == 0 && GuideFile_Text(client, step.id, "before", text, sizeof(text)))
	{
		Titan_PrintToChat(client, "Hint: %s", text);
		return;
	}
	if ((more && GuideFile_Text(client, step.id, "more", text, sizeof(text)))
		|| GuideFile_Text(client, step.id, "say", text, sizeof(text)))
	{
		Titan_PrintToChat(client, "Hint: %s", text);
	}
}

/** A new step: forget the places of the last one. */
void Guide_SpotsLoad(GuideStep step)
{
	s_iSpotCount = 0;
	s_iSpotOpen = 1 << GUIDE_SPOTS;
	s_fSpotFind = 0.0;
	s_vSpotAt = step.at;
	strcopy(s_sSpotStep, sizeof(s_sSpotStep), step.id);
	char parts[GUIDE_SPOTS][96];
	int count = step.spots[0] == '\0' ? 0 : ExplodeString(step.spots, "|", parts, sizeof(parts), sizeof(parts[]));
	for (int i = 0; i < count; i++)
	{
		if (!Guide_SpotParse(parts[i], s_Spots[s_iSpotCount]))
		{
			LogError("titan-mvm: guide of %s, step %s: can't read the place \"%s\"", g_sGuideMap, step.id, parts[i]);
			continue;
		}
		s_iSpotRef[s_iSpotCount] = 0;
		s_bSpotUsed[s_iSpotCount] = false;
		s_iSpotCount++;
	}
	s_iSpotPlaces = s_iSpotCount;
	s_iSpotAlive = step.alive;
	s_fLiveDraw = 0.0;
	if (step.alive == GUIDE_ALIVE_NONE)
	{
		return;
	}
	for (; s_iSpotCount < GUIDE_SPOTS; s_iSpotCount++)
	{
		s_Spots[s_iSpotCount].id = -1;
		s_Spots[s_iSpotCount].moves = true;
		s_iSpotRef[s_iSpotCount] = 0;
	}
	if (s_iSpotPlaces == 0 && !step.marked)
	{
		s_iSpotOpen = 0;
	}
}

/** An output of the step's `use` list fired at one of its places. False when that place was done before. */
bool Guide_SpotUsed(const char[] sig)
{
	if (s_iSpotPlaces == 0 || Guide_CountsAgain(sig))
	{
		return true;
	}
	char cls[64], name[96], output[64];
	int id;
	if (!Guide_Split(sig, cls, sizeof(cls), name, sizeof(name), id, output, sizeof(output)))
	{
		return true;
	}
	for (int i = 0; i < s_iSpotPlaces; i++)
	{
		if (s_Spots[i].id == id)
		{
			bool before = s_bSpotUsed[i];
			s_bSpotUsed[i] = true;
			return !before; // it opens again after a wrong try, but that is no progress
		}
	}
	return true;
}

static void Guide_SpotsFind()
{
	bool missing = false;
	for (int i = 0; i < s_iSpotPlaces; i++)
	{
		missing = missing || s_iSpotRef[i] == 0;
	}
	if (!missing || GetGameTime() < s_fSpotFind)
	{
		return;
	}
	s_fSpotFind = GetGameTime() + GUIDE_FIND_WAIT;
	int last = GetMaxEntities();
	for (int entity = MaxClients + 1; entity < last; entity++)
	{
		if (!IsValidEntity(entity) || !HasEntProp(entity, Prop_Data, "m_iHammerID"))
		{
			continue;
		}
		int id = GetEntProp(entity, Prop_Data, "m_iHammerID");
		for (int i = 0; id > 0 && i < s_iSpotPlaces; i++)
		{
			if (s_iSpotRef[i] == 0 && s_Spots[i].id == id)
			{
				s_iSpotRef[i] = EntIndexToEntRef(entity);
			}
		}
	}
}

/** The robots of the step that live now. */
int Guide_LiveCount()
{
	int count = 0;
	for (int i = s_iSpotPlaces; i < s_iSpotCount; i++)
	{
		count += s_iSpotRef[i] != 0 ? 1 : 0;
	}
	return count;
}

/** The bits of s_iSpotOpen that are robots. */
static int Guide_LiveBits()
{
	return (1 << GUIDE_SPOTS) - (1 << s_iSpotPlaces);
}

/** A step about robots: a marker on each that lives. With none, and no places in the file, it is at `at` when the step
 *  has a `mark`, else nowhere. `moved`: the places of the file changed. */
static void Guide_SpotsLive(GuideStep step, bool moved)
{
	int found[GUIDE_SPOTS];
	int count = Guide_LiveFind(step, found, sizeof(found));
	bool changed = Guide_LiveSlots(s_iSpotRef, GUIDE_SPOTS, found, count, s_iSpotPlaces);
	if (!changed && !moved && GetGameTime() < s_fLiveDraw)
	{
		return;
	}
	s_fLiveDraw = GetGameTime() + GUIDE_FIND_WAIT; // again now and then, for who could not see the robot yet
	s_iSpotOpen &= ~Guide_LiveBits();
	if (s_iSpotPlaces == 0)
	{
		s_iSpotOpen = count == 0 && step.marked ? 1 << GUIDE_SPOTS : 0;
	}
	for (int i = s_iSpotPlaces; i < GUIDE_SPOTS; i++)
	{
		s_iSpotOpen |= s_iSpotRef[i] != 0 ? 1 << i : 0;
	}
	int players = Guide_MarkAgain(true);
	if (changed)
	{
		LogMessage("titan-mvm: guide targets: map %s, step %s, %d alive, markers moved for %d players", g_sGuideMap, step.id, count, players);
	}
}

/** Draw the markers again for everyone who has them. `all`: also for who asked while there was nothing to mark. */
static int Guide_MarkAgain(bool all)
{
	int players = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		float left = s_fGuideMarked[client] - GetGameTime();
		if ((all || s_iGuideMarked[client] != 0) && left > 1.0 && Mvm_IsHuman(client))
		{
			Guide_Mark(client, left);
			players++;
		}
	}
	return players;
}

/** Look which places are open now, and which robots live. True when the places changed: then the team goes to another
 *  one. A robot that is out or down is no other place to go to. Every marker on a screen moves along. */
bool Guide_SpotsLook(GuideStep step)
{
	bool moved = s_iSpotPlaces > 0 && Guide_SpotsPlaces(step);
	if (s_iSpotAlive != GUIDE_ALIVE_NONE)
	{
		Guide_SpotsLive(step, moved);
	}
	else if (moved)
	{
		Guide_MarkAgain(false);
	}
	return moved;
}

/** The places of the file that are open now. True when that changed. */
static bool Guide_SpotsPlaces(GuideStep step)
{
	Guide_SpotsFind();
	int id[GUIDE_SPOTS], after[GUIDE_SPOTS];
	bool there[GUIDE_SPOTS], used[GUIDE_SPOTS];
	for (int i = 0; i < s_iSpotPlaces; i++)
	{
		id[i] = s_Spots[i].id;
		after[i] = s_Spots[i].after;
		used[i] = step.once && s_bSpotUsed[i];
		int entity = s_iSpotRef[i] == 0 ? -1 : EntRefToEntIndex(s_iSpotRef[i]);
		there[i] = entity > 0 && (!HasEntProp(entity, Prop_Data, "m_bDisabled") || GetEntProp(entity, Prop_Data, "m_bDisabled") == 0);
	}
	int open = Guide_SpotsOpen(id, after, there, used, s_iSpotPlaces);
	int robots = s_iSpotOpen & Guide_LiveBits();
	if ((open == 0 && robots == 0) || open == s_iSpotOpen - robots)
	{
		return false; // none for a moment, while the map opens the next one
	}
	s_iSpotOpen = open | robots;
	return true;
}

/** Where a player has to go for this place. For a moving thing that is `at`: a ship that comes
 *  closer is no progress of the team, and there is no way into the sky. */
static void Guide_SpotPlace(int spot, float at[3])
{
	at = spot < s_iSpotCount && !s_Spots[spot].moves ? s_Spots[spot].at : s_vSpotAt;
}

/** The entity the marker of this place stays on, 0 for a fixed place. */
static int Guide_SpotFollow(int spot)
{
	int entity = spot < s_iSpotCount && s_Spots[spot].moves ? EntRefToEntIndex(s_iSpotRef[spot]) : 0;
	return entity > 0 ? entity : 0;
}

/** The open place nearest to `from`, and how far it is, -1 without one. */
float Guide_Nearest(const float from[3], float at[3])
{
	float best = -1.0, place[3];
	for (int i = 0; i <= GUIDE_SPOTS; i++)
	{
		if ((s_iSpotOpen & (1 << i)) == 0)
		{
			continue;
		}
		Guide_SpotPlace(i, place);
		float distance = GetVectorDistance(from, place);
		if (best < 0.0 || distance < best)
		{
			best = distance;
			at = place;
		}
	}
	return best;
}

/** How many places are open now. */
int Guide_OpenCount()
{
	int count = 0;
	for (int i = 0; i <= GUIDE_SPOTS; i++)
	{
		count += (s_iSpotOpen & (1 << i)) != 0 ? 1 : 0;
	}
	return count;
}

/** The markers at every open place, for this player only. */
void Guide_Mark(int client, float seconds)
{
	char text[GUIDE_TEXT];
	float at[3];
	for (int i = 0; i <= GUIDE_SPOTS; i++)
	{
		if ((s_iSpotOpen & (1 << i)) != 0)
		{
			if (i < s_iSpotPlaces && s_Spots[i].label[0] != '\0')
			{
				strcopy(text, sizeof(text), s_Spots[i].label);
			}
			else if (i >= s_iSpotPlaces && i < s_iSpotCount)
			{
				Guide_LiveText(s_iSpotAlive, text, sizeof(text));
			}
			else if (!GuideFile_Text(client, s_sSpotStep, "mark", text, sizeof(text)))
			{
				strcopy(text, sizeof(text), "Go here");
			}
			at = i < s_iSpotPlaces ? s_Spots[i].at : s_vSpotAt;
			int follow = Guide_SpotFollow(i);
			if (follow > 0 && i >= s_iSpotPlaces)
			{
				GetEntPropVector(follow, Prop_Data, "m_vecAbsOrigin", at);
			}
			Guide_Annotate(client, GUIDE_ANNOTATION_ID + i, at, text, seconds, follow);
		}
		else if ((s_iGuideMarked[client] & (1 << i)) != 0)
		{
			Guide_Hide(client, GUIDE_ANNOTATION_ID + i);
		}
	}
	s_iGuideMarked[client] = s_iSpotOpen;
	s_fGuideMarked[client] = GetGameTime() + seconds;
}

void Guide_Annotate(int client, int id, const float at[3], const char[] text, float seconds, int follow = 0)
{
	Event event = CreateEvent("show_annotation", true);
	if (event == null)
	{
		return;
	}
	event.SetFloat("worldPosX", at[0]);
	event.SetFloat("worldPosY", at[1]);
	event.SetFloat("worldPosZ", at[2] + GUIDE_HEIGHT);
	event.SetInt("id", id);
	if (follow > 0)
	{
		event.SetInt("follow_entindex", follow);
	}
	event.SetFloat("lifetime", seconds);
	event.SetString("text", text);
	event.SetInt("visibilityBitfield", -1);
	event.SetBool("show_distance", true);
	event.SetBool("show_effect", false);
	event.SetString("play_sound", "misc/null.wav");
	event.FireToClient(client);
	event.Cancel();
}

void Guide_Hide(int client, int id)
{
	Event event = CreateEvent("hide_annotation", true);
	if (event != null)
	{
		event.SetInt("id", id);
		event.FireToClient(client);
		event.Cancel();
	}
}

/** The step is over, or the guide stops: take every marker and trail away. */
void Guide_HideAll()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		bool here = Mvm_IsHuman(client);
		for (int i = 0; here && i <= GUIDE_SPOTS; i++)
		{
			if ((s_iGuideMarked[client] & (1 << i)) != 0)
			{
				Guide_Hide(client, GUIDE_ANNOTATION_ID + i);
			}
		}
		Guide_RouteStop(client, here);
		Guide_Unmark(client);
	}
}

/** A robot at this height waits for a later room than the boss fight the team is at (#5434). */
bool Guide_LaterRoom(float height)
{
	GuideStep step;
	return Guide_Where(step) >= GuideWhere_Soon && Stuck_LaterRoom(height, step.at[2], step.level);
}
