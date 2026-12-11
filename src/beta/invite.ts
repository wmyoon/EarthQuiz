// A league's invitation, taken up on the welcome by someone new to EarthQuiz (WM, 11 Dec 2026: asked once, not
// again after choosing a name). Kept in memory only: after a reload the invitation is simply shown again.
let accepted: string | null = null;

/** The code of the invitation they said yes to, or null when joining didn't go through. */
export const acceptInvite = (code: string | null): void => {
  accepted = code;
};
export const inviteAccepted = (code: string): boolean => accepted === code;
