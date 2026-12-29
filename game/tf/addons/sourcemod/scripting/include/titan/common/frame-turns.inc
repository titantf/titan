// Players in turn, one a frame: for work that is small for one player and too
// much for a full server in one frame, as reading everybody's contracts is.
//
// Use: Clear() and Add() everybody, then a RequestFrame() callback that Take()s
// one, asks for the next frame and does the work, until Take() gives 0. A player
// may be gone by then: look the userid up.
#if defined _titan_common_frame_turns_included
 #endinput
#endif
#define _titan_common_frame_turns_included

enum struct TitanFrameTurns
{
	int users[MAXPLAYERS + 1];
	int count;
	int next;

	void Clear()
	{
		this.count = 0;
		this.next = 0;
	}

	void Add(int userid)
	{
		if (this.count <= MAXPLAYERS)
		{
			this.users[this.count] = userid;
			this.count++;
		}
	}

	bool Waiting()
	{
		return this.next < this.count;
	}

	/** The userid whose turn it is, once each; 0 when everybody had theirs. */
	int Take()
	{
		if (this.next >= this.count)
		{
			return 0;
		}
		int userid = this.users[this.next];
		this.next++;
		return userid;
	}
}
