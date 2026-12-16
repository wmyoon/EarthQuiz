// Builds the globe's land off the main thread (~0.06 s on an M1 Max, twice that for the sharper land, and several
// times as long on a phone), so the page keeps responding while the 3D globe gets ready.
import './workerWindow';
import { decodeGlobe, GlobeFile } from '../data/globe';
import { buildLandBuffers, landParts, toMessage, unpackShapes } from './landBuild';
import type { LandJob } from './landLoader';

// The page sends what it has already downloaded, so no file is fetched twice: the text of world-globe.json, or the
// shapes it scores against.
self.onmessage = (event: MessageEvent<LandJob & { resolution: number }>) => {
  try {
    const job = event.data;
    const shapes = 'text' in job ? decodeGlobe(JSON.parse(job.text) as GlobeFile) : unpackShapes(job.packed);
    const message = toMessage(buildLandBuffers(landParts(shapes), job.resolution));
    (self as unknown as Worker).postMessage({ ok: true, message }, [message.positions.buffer, message.index.buffer, message.lines.buffer]);
  } catch (error) {
    (self as unknown as Worker).postMessage({ ok: false, error: String(error) });
  }
};
