// Builds the globe's land off the main thread (~0.05 s on an M1 Max, several times that on a phone),
// so the page keeps responding while the 3D globe gets ready.
import './workerWindow';
import { decodeGlobe, GlobeFile } from '../data/globe';
import { buildLandBuffers, landParts, toMessage } from './landBuild';

// The page sends the text of world-globe.json it already downloaded, so the file is fetched once.
self.onmessage = (event: MessageEvent<{ resolution: number; text: string }>) => {
  try {
    const shapes = decodeGlobe(JSON.parse(event.data.text) as GlobeFile);
    const message = toMessage(buildLandBuffers(landParts(shapes), event.data.resolution));
    (self as unknown as Worker).postMessage({ ok: true, message }, [message.positions.buffer, message.index.buffer, message.lines.buffer]);
  } catch (error) {
    (self as unknown as Worker).postMessage({ ok: false, error: String(error) });
  }
};
