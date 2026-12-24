import worker from '../../src/index';
import type { Env } from '../../src/types';

// Pages Function: delegate /api/* to the same app as the Worker build.
// (Pages has no cron — token rotation only runs on Workers.)
export const onRequest: PagesFunction<Env> = (context) =>
  worker.fetch(context.request, context.env, context as unknown as ExecutionContext);
