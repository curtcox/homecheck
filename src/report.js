/**
 * The report: the verdict, the faults by router name and the baseline's number. Addresses, MAC
 * addresses and keys stay on this computer, since they can locate a house and map its network.
 */
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_PROBLEMS = 50;

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Remember a report that could not be sent, for up to a day; a repeat of the last is only counted. */
export function remember(missed, { at, verdict, faults }) {
  const entries = (missed?.entries ?? []).filter((entry) => Date.parse(entry.until) > Date.parse(at) - DAY_MS);
  const last = entries.at(-1);
  if (last && last.verdict === verdict && same(last.faults, faults)) last.until = at;
  else entries.push({ since: at, until: at, verdict, faults });
  return { entries: entries.slice(-MAX_PROBLEMS) };
}

export const buildReport = ({ baseline, result, at, missed }) => ({
  version: 1,
  at,
  baseline,
  ...result,
  ...(missed?.entries?.length ? { missed: missed.entries } : {}),
});
