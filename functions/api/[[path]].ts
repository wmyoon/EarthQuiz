// Cloudflare Pages Function for every /api/* request (public/_routes.json sends nothing else here).
// The API itself is in server/routes.ts; the Daily answer keys are generated at deploy time by
// scripts/build-answer-keys.ts and bundled into this Function only.
import keys from '../../server/generated/answer-keys.js';
import { warmUp } from '../../server/answerKeys';
import { handleApi } from '../../server/routes';
import type { PagesContext } from '../../server/types';

// At isolate start-up, not in a request: keeps a first Daily post within Workers Free's CPU limit.
warmUp(keys);

export const onRequest = (context: PagesContext): Promise<Response> => handleApi(context.request, context.env, { keys });
