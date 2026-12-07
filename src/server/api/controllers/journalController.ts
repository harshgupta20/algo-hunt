import { jrEditRowsSchema, jrOrderInputSchema, jrPreviewSchema, jrSettingsSchema } from '@/shared/journal';
import type { AppContext } from '../context';
import { statusError, type Handler } from '../http';
import { parse } from '../schemas';

function wrap(h: Handler): Handler {
  return async (req) => {
    try {
      return await h(req);
    } catch (err) {
      const e = statusError(err, 'JournalError');
      if (e) return Response.json({ error: e.message }, { status: e.status });
      throw err;
    }
  };
}

/** The trading journal: lists, trades entered in the app, Google Sheet links and prices for the holdings. */
export function journalController(ctx: AppContext) {
  const svc = () => ctx.journal.service;
  const handlers = {
    state: () => svc().state(),
    saveSettings: (req) => svc().saveSettings(parse(jrSettingsSchema, req.body)),
    addOrder: async (req) => Response.json(await svc().addOrder(parse(jrOrderInputSchema, req.body)), { status: 201 }),
    updateOrder: (req) => svc().updateOrder(req.params.id!, parse(jrOrderInputSchema, req.body)),
    editRows: (req) => {
      const { ids, ...edit } = parse(jrEditRowsSchema, req.body);
      return svc().editRows(ids, Object.fromEntries(Object.entries(edit).filter(([, v]) => v !== undefined)));
    },
    removeOrder: async (req) => {
      await svc().removeOrder(req.params.id!);
      return undefined;
    },
    preview: (req) => svc().preview(parse(jrPreviewSchema, req.body).url),
    sync: (req) => svc().sync(req.params.id!),
    quotes: (req) =>
      svc().quotes(
        (req.query.get('symbols') ?? '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    benchmarks: (req) => {
      const from = req.query.get('from') ?? '';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) return Response.json({ error: '“from” must be a date (YYYY-MM-DD)' }, { status: 400 });
      return svc().benchmarks(
        (req.query.get('symbols') ?? '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        from,
      );
    },
  } satisfies Record<string, Handler>;
  return Object.fromEntries(Object.entries(handlers).map(([k, h]) => [k, wrap(h as Handler)])) as Record<keyof typeof handlers, Handler>;
}
