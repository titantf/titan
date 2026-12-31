// titan-autoplay: when a bot stops holding a point of its own team (#1417). Holding was always nearer than taking the next
// one for a bot that stood on a point, so it stayed there for the whole round.

#define HOLD_SECONDS 20.0    // on the point with no enemy in sight, while the team can take another one
#define HOLD_OFF 60.0        // seconds that it then leaves holding to others

static float s_flHoldSince[MAXPLAYERS + 1];
static float s_flHoldLook[MAXPLAYERS + 1];   // last time that it was seen holding
static float s_flHoldOff[MAXPLAYERS + 1];
int g_iHoldLeft;                            // trial: quiet points left

void Hold_Reset(int client)
{
	s_flHoldLook[client] = -10.0;
	s_flHoldOff[client] = 0.0;
}

/** True when the bot goes for the point that the team can take. dist: how far it is from the one it would hold. */
bool Hold_Enough(int client, float dist)
{
	float now = GetGameTime();
	if (now < s_flHoldOff[client])
	{
		return true;
	}
	if (dist > 200.0)
	{
		return false;
	}
	if (now - s_flHoldLook[client] > 5.0 || now < s_flHoldLook[client] || now - g_Sight[client].seenAt < 3.0)
	{
		s_flHoldSince[client] = now;
	}
	s_flHoldLook[client] = now;
	if (now - s_flHoldSince[client] < HOLD_SECONDS)
	{
		return false;
	}
	s_flHoldLook[client] = -10.0;
	s_flHoldOff[client] = now + HOLD_OFF;
	g_iHoldLeft++;
	return true;
}
