// Builds the globe's land off the main thread (~0.15 s on an M1, several times that on a phone),
// so the page keeps responding while the 3D globe gets ready.
import './workerWindow';
import { dataUrl, decodeGlobe, GlobeFile } from '../data/globe';
import { buildLandBuffers, landParts, toMessage } from './landBuild';

self.onmessage = async (event: MessageEvent<{ resolution: number }>) => {
  try {
    const response = await fetch(dataUrl('world', 'globe'));
    if (!response.ok) throw new Error('Could not load the globe shapes');
    const shapes = decodeGlobe((await response.json()) as GlobeFile);
    const message = toMessage(buildLandBuffers(landParts(shapes), event.data.resolution));
    (self as unknown as Worker).postMessage({ ok: true, message }, [message.positions.buffer, message.index.buffer, message.lines.buffer]);
  } catch (error) {
    (self as unknown as Worker).postMessage({ ok: false, error: String(error) });
  }
};
