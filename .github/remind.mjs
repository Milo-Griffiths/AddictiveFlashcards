// Sends the study reminder push for Flow Cards (see workflows/reminders.yml and remind.js in the app).
//   node remind.mjs check   → writes send=true to $GITHUB_OUTPUT when a reminder time is coming up
//   node remind.mjs send    → sends the push (needs the web-push package)
// The push carries no words: the phone writes the words itself from what it knows about today's cards.
import { appendFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const raw = (process.env.FLOW_REMINDER || '').trim();
const out = (k, v) => process.env.GITHUB_OUTPUT && appendFileSync(process.env.GITHUB_OUTPUT, `${k}=${v}\n`);

function readCode() {
  if (!raw.startsWith('flow1.')) throw new Error('FLOW_REMINDER is not a setup code from the app. Copy it again from Flow → Settings → Daily goal & reminders.');
  const json = Buffer.from(raw.slice(6).replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
  const c = JSON.parse(json);
  if (!c.sub || !c.sub.endpoint || !c.pub || !c.priv) throw new Error('FLOW_REMINDER is missing parts. Copy the setup code again from the app.');
  return c;
}

if (process.argv[2] === 'check') {
  if (!raw) { console.log('No FLOW_REMINDER secret yet, so no reminders are set up.'); process.exit(0); }
  const c = readCode();
  if (process.env.FORCE === 'true') { console.log('Test run: sending now.'); out('send', 'true'); process.exit(0); }
  // this run is scheduled for 10 minutes before the hour; even if GitHub starts it late, it belongs to the next hour
  const soon = new Date(Date.now() + 10 * 60e3);
  const hour = +new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: c.tz || 'Europe/London' }).format(soon);
  const due = (c.at || []).includes(hour);
  console.log(`Local hour coming up: ${hour}:00 (${c.tz}). Reminder times: ${(c.at || []).map((h) => h + ':00').join(', ') || 'none'}. ${due ? 'Sending.' : 'Nothing to send.'}`);
  out('send', due ? 'true' : 'false');
} else if (process.argv[2] === 'send') {
  const c = readCode();
  const webpush = createRequire(import.meta.url)('web-push');
  webpush.setVapidDetails('https://github.com/' + (process.env.GITHUB_REPOSITORY || ''), c.pub, c.priv);
  try {
    const r = await webpush.sendNotification(c.sub, JSON.stringify({ kind: 'remind' }), { TTL: 3 * 3600, urgency: 'high' });
    console.log(`Sent (push service answered ${r.statusCode}).`);
  } catch (e) {
    if (e.statusCode === 404 || e.statusCode === 410) {
      console.error('::error::The phone has stopped accepting these reminders (the subscription expired or Flow was removed). '
        + 'Open Flow → Settings → Daily goal & reminders, turn reminders on again, and replace the FLOW_REMINDER secret with the new code.');
    } else console.error(`::error::Sending the reminder failed: ${e.statusCode || ''} ${e.body || e.message}`);
    process.exit(1);
  }
} else {
  console.error('usage: node remind.mjs check|send'); process.exit(2);
}
