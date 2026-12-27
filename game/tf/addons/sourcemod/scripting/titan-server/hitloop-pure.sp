// titan-server: how deep the hit that runs now is inside other hits, and when that is a loop. No game calls, so tests/ can
// run it.

/** Hits inside each other. A row of robots that blow each other up is a few deep; an endless loop fills the 8 MB stack. */
#define HITLOOP_LIMIT 64

enum HitLoopStep
{
	HitLoop_Fine,      // let the hit through
	HitLoop_Found,     // the hit that is one too deep: block and log it
	HitLoop_Block      // a later hit of the same chain: block it
}

int g_iHitDepth;
bool g_bHitLoop;       // this chain went too deep

/** A hit starts. After a loop is found each new hit is blocked until the first hit of the chain is over: one that hits
 *  several players per step would otherwise go to the limit again and again on its way back. */
HitLoopStep HitLoop_Enter()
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
	return HitLoop_Fine;
}

/** A hit is over, also a blocked one. */
void HitLoop_Leave()
{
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
	g_bHitLoop = false;
}
