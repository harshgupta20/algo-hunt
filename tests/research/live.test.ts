/** The Research scanner's live updates run only in NSE hours (plus a closing update), never on weekends or holidays. */
import { describe, expect, it } from 'vitest';
import { marketLive } from '../../src/server/research/research';

const at = (day: string, hhmm: string) => Date.parse(`${day}T${hhmm}:00+05:30`);
const none = new Set<string>();

describe('marketLive', () => {
  it('open 09:15–15:30 IST on a weekday, then a closing window to 15:45', () => {
    expect(marketLive(at('2026-12-16', '09:14'), none)).toEqual({ open: false, afterClose: false });
    expect(marketLive(at('2026-12-16', '09:15'), none)).toEqual({ open: true, afterClose: false });
    expect(marketLive(at('2026-12-16', '15:29'), none)).toEqual({ open: true, afterClose: false });
    expect(marketLive(at('2026-12-16', '15:30'), none)).toEqual({ open: false, afterClose: true });
    expect(marketLive(at('2026-12-16', '15:45'), none)).toEqual({ open: false, afterClose: false });
  });
  it('closed on weekends and listed holidays', () => {
    expect(marketLive(at('2026-12-19', '11:00'), none).open).toBe(false); // Saturday
    expect(marketLive(at('2026-12-25', '11:00'), new Set(['2026-12-25'])).open).toBe(false);
  });
});
