import worker from '../../src/index';
import type { Env } from '../../src/types';

// Pages Function: public share links /s/:token reuse the Worker app.
export const onRequest: PagesFunction<Env> = (context) =>
  worker.fetch(context.request, context.env, context as unknown as ExecutionContext);
