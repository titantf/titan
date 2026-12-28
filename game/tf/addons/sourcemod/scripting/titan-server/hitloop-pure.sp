// titan-server: how deep the hit that runs now is inside other hits, and when that is a loop. No game calls, so tests/ can
// run it.

/** Hits inside each other. A row of robots that blow each other up is a few deep; an endless loop fills the 8 MB stack. */
#define HITLOOP_LIMIT 64

enum HitLoopStep
{
	HitLoop_Fine,      // let the hit through
	HitLoop_Found,     // the hit that is one too deep: block and log it
	HitLoop_Block,     // a later hit of the same chain: block it
	HitLoop_Reflected  // a reflected hit that was reflected again: block it
}

int g_iHitDepth;
int g_iHitReflect;     // the depth of the reflected hit that runs now, 0 = none
bool g_bHitLoop;       // this chain went too deep

/** A hit starts. After a loop is found each new hit is blocked until the first hit of the chain is over: one that hits
 *  several players per step would otherwise go to the limit again and again on its way back.
 *  `reflect`: the hit is one that the Reflect power-up sends back. Two players with it would send one hit back and forth
 *  without end, so a hit goes back once. */
HitLoopStep HitLoop_Enter(bool reflect = false)
{
	g_iHitDepth++;
	if (g_bHitLoop)
	{
		return HitLoop_Block;
	}
	if (g_iHitDepth > HITLOOP_LIMIT)
	{
		g_bHitLoop = true;
		return HitLoop_Found;
	}
	if (reflect)
	{
		if (g_iHitReflect > 0)
		{
			return HitLoop_Reflected;
		}
		g_iHitReflect = g_iHitDepth;
	}
	return HitLoop_Fine;
}

/** A hit is over, also a blocked one. */
void HitLoop_Leave()
{
	if (g_iHitDepth == g_iHitReflect)
	{
		g_iHitReflect = 0;
	}
	if (g_iHitDepth > 0)
	{
		g_iHitDepth--;
	}
	if (g_iHitDepth == 0)
	{
		g_bHitLoop = false;
	}
}

/** Between two frames no hit runs. */
void HitLoop_Reset()
{
	g_iHitDepth = 0;
	g_iHitReflect = 0;
	g_bHitLoop = false;
}
