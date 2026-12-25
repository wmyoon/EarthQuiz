// Records of play: the round on screen, from its start to each answer (beta/records.ts). Every game screen
// calls this with its round, or null when there's none to record (an intro, a summary, or practice that
// repeats missed questions). Finishing is recorded by recordRound, with the same round id.
import { useEffect } from 'react';
import { RoundInProgress, recordInRound } from './records';

export const useRoundRecord = (round: RoundInProgress | null): void => {
  useEffect(() => {
    if (round) recordInRound(round);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new object each render: only these three move
  }, [round?.roundId, round?.answered, round?.asking]);
};
