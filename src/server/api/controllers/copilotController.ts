import { copilotSettingsSchema } from '@/shared/v2/copilot';
import { straddleParamsSchema, type StraddleParams } from '@/shared/v2/straddle';
import type { AppContext } from '../context';
import { statusError, type Handler } from '../http';
import { parse } from '../schemas';

function wrap(h: Handler): Handler {
  return async (req) => {
    try {
      return await h(req);
    } catch (err) {
      const e = statusError(err, 'CopilotError');
      if (e) return Response.json({ error: e.message }, { status: e.status });
      throw err;
    }
  };
}

/** The Co-pilot: its account and activity, settings and risk rules, closing a trade by hand, starting over. */
export function copilotController(ctx: AppContext) {
  const svc = () => ctx.v2.copilot;
  const handlers = {
    state: () => svc().state(),
    saveSettings: (req) => svc().saveSettings(parse(copilotSettingsSchema, req.body)),
    close: (req) => svc().close(req.params.id!),
    startOver: () => svc().startOver(),
    startStraddle: (req) => svc().startStraddle(parse(straddleParamsSchema, req.body) as StraddleParams),
    straddleJob: (req) => svc().straddleJob(req.params.id!),
    latestStraddle: () => ({ job: svc().latestStraddle() }),
    straddleChart: (req) => svc().straddleChart(req.params.id!, Number(req.params.n)),
    cancelStraddle: (req) => svc().cancelStraddle(req.params.id!),
  } satisfies Record<string, Handler>;
  return Object.fromEntries(Object.entries(handlers).map(([k, h]) => [k, wrap(h as Handler)])) as Record<keyof typeof handlers, Handler>;
}
