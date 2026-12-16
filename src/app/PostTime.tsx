// The time left, on the Post button of a finished Daily (WM, 15 Dec 2026): the five minutes run until the score
// is posted, not until the last answer.
import { useEffect, useState } from 'react';
import type { DailyRecord } from '../store/progress';
import { clockFace, digits, spokenRoughly } from './clockFace';

export const PostTime = ({ record }: { record: DailyRecord }) => {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, []);
  const face = clockFace(record, now);
  if (!face) return null;
  return (
    <>
      <span className="post-time" aria-hidden="true">
        {' · '}
        {face.kind === 'over' ? 'over time' : digits(face.seconds)}
      </span>
      <span className="sr-only">, {spokenRoughly(face)}</span>
    </>
  );
};
