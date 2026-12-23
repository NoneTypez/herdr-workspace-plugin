// «Лимит близок»: one notification per window (key = window + its reset time) at 85% and over.
// `sent` is the list of keys already notified; the caller keeps it (localStorage).

const HOT = 85;
const KEEP = 8;

export function limitAlerts(view, sent) {
  const done = new Set(sent ?? []);
  const alerts = [];
  for (const w of view?.windows ?? []) {
    if (w.missing || w.expired || w.used < HOT) continue;
    const key = `${w.key}@${w.resetsAt}`;
    if (done.has(key)) continue;
    done.add(key);
    alerts.push({
      key,
      title: `Лимит Claude ${w.label}: ${w.used}%`,
      body: `${w.used}% окна ${w.label} израсходовано, сброс ${w.reset}`,
    });
  }
  return { alerts, sent: [...done].slice(-KEEP) };
}
