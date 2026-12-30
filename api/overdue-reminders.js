// Lucky Cats Planner — daily "missed deadline" reminder emails.
//
// Vercel Cron calls GET /api/overdue-reminders once a day with
//   Authorization: Bearer <CRON_SECRET>
// Anything else gets 401 and nothing happens. Add ?dry=1 to count without sending or logging.
//
// Environment variables (Vercel -> Settings -> Environment Variables):
//   CRON_SECRET               required. Long random string. Vercel Cron sends it automatically.
//   FIREBASE_SERVICE_ACCOUNT  required. The whole service-account JSON.
//   GMAIL_USER                required to send. The team Gmail address.
//   GMAIL_APP_PASSWORD        required to send. A Google App Password for that account.
//   TEAM_TZ                   optional. Default America/New_York.
//   APP_URL                   optional. Default https://luckycats-ganntchart.vercel.app/
//
// Who gets an email: a chart member M, for a task where task.claimedBy === M.id and
// task.memberIds includes M.id (they took it themselves), the task isn't done and isn't a
// milestone, and its end date is before today (in TEAM_TZ) but no more than 14 days ago.
// M must be linked to an account (M.uid) that is still on the team, with an email, and
// users/{uid}.emailReminders must not be false. One email per (team, task, member, end date);
// each is recorded in reminderLog/{teamId}__{taskId}__{memberId}.

'use strict';

const crypto = require('crypto');
const admin = require('firebase-admin');
const nodemailer = require('nodemailer');

const LOOKBACK_DAYS = 14;
const MAX_EMAILS_PER_RUN = 200;
const DEFAULT_TZ = 'America/New_York';
const DEFAULT_APP_URL = 'https://luckycats-ganntchart.vercel.app/';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// ---------- setup (once per cold start) ----------

let db = null;
function getDb() {
  if (db) return db;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT is not set');
  let sa;
  try {
    sa = JSON.parse(raw);
  } catch (e) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT is not valid JSON');
  }
  if (typeof sa.private_key === 'string') sa.private_key = sa.private_key.replace(/\\n/g, '\n');
  const app = admin.apps.length ? admin.app() : admin.initializeApp({ credential: admin.credential.cert(sa) });
  db = app.firestore();
  return db;
}

let transporter = null;
function getTransporter() {
  if (transporter) return transporter;
  transporter = nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD },
  });
  return transporter;
}

// ---------- helpers ----------

function authorized(req) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false; // fail closed
  const header = req.headers && req.headers.authorization;
  if (typeof header !== 'string') return false;
  const expected = Buffer.from('Bearer ' + secret, 'utf8');
  const given = Buffer.from(header, 'utf8');
  if (given.length !== expected.length) return false;
  return crypto.timingSafeEqual(given, expected);
}

function todayIn(timeZone) {
  const fmt = (tz) => new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
  try {
    return fmt(timeZone);
  } catch (e) {
    console.error('Invalid TEAM_TZ, using ' + DEFAULT_TZ);
    return fmt(DEFAULT_TZ);
  }
}

// 'YYYY-MM-DD' minus n days, as 'YYYY-MM-DD'.
function minusDays(ymd, n) {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d - n)).toISOString().slice(0, 10);
}

// Make an id safe for a Firestore document id (no '/', no '.', bounded length).
function safeId(id) {
  return String(id).slice(0, 200).replace(/[^A-Za-z0-9_-]/g, (c) => '~' + c.charCodeAt(0).toString(16));
}

// Error text for logs, with anything that looks like an email address removed.
function errText(err) {
  const msg = err && err.message ? String(err.message) : 'error';
  return msg.replace(/[^\s<>"'(),;:]+@[^\s<>"'(),;:]+/g, '[email]').slice(0, 300);
}

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// Strip line breaks so user text can't mess up the subject header.
function oneLine(s, max) {
  const t = String(s == null ? '' : s).replace(/[\r\n\t]+/g, ' ').trim();
  return t.length > max ? t.slice(0, max - 1) + '…' : t;
}

// '2026-12-29' -> 'Tuesday, December 29' (falls back to the raw string).
function prettyDate(ymd) {
  try {
    const [y, m, d] = ymd.split('-').map(Number);
    return new Intl.DateTimeFormat('en-US', {
      timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric',
    }).format(new Date(Date.UTC(y, m - 1, d)));
  } catch (e) {
    return ymd;
  }
}

function buildEmail({ firstName, teamName, tasks, appUrl }) {
  const n = tasks.length;
  const subject = n === 1
    ? 'Missed deadline: ' + oneLine(tasks[0].title, 120)
    : 'You missed ' + n + ' deadlines in ' + oneLine(teamName, 80);
  const greet = firstName ? 'Hi ' + firstName + ',' : 'Hi,';
  const intro = n === 1
    ? 'Heads up: a task you took on in ' + teamName + ' is past its deadline and isn\'t marked done yet.'
    : 'Heads up: ' + n + ' tasks you took on in ' + teamName + ' are past their deadlines and aren\'t marked done yet.';
  const why = 'You\'re getting this because you took ' + (n === 1 ? 'this task' : 'these tasks') + ' yourself in the Lucky Cats Planner.';
  const next = 'No worries, it happens! When you get a chance, open the planner and either mark '
    + (n === 1 ? 'it' : 'each one') + ' done or move the deadline so the team knows where things stand.';
  const stop = 'To stop these emails: open the planner → your account → turn off deadline emails.';

  const textLines = tasks.map((t) =>
    '- ' + oneLine(t.title, 200) + (t.subsystem ? ' (' + oneLine(t.subsystem, 80) + ')' : '') + ', due ' + prettyDate(t.end));
  const text = [greet, '', intro, '', ...textLines, '', next, '', 'Open the planner: ' + appUrl, '', why, stop, '', '— Lucky Cats Planner'].join('\n');

  const rows = tasks.map((t) =>
    '<li style="margin:0 0 6px"><strong>' + esc(oneLine(t.title, 200)) + '</strong>'
    + (t.subsystem ? ' <span style="color:#666">(' + esc(oneLine(t.subsystem, 80)) + ')</span>' : '')
    + '<br><span style="color:#666">Deadline: ' + esc(prettyDate(t.end)) + '</span></li>').join('');
  const html = '<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5;color:#111;max-width:560px">'
    + '<p>' + esc(greet) + '</p>'
    + '<p>' + esc(intro) + '</p>'
    + '<ul style="padding-left:20px">' + rows + '</ul>'
    + '<p>' + esc(next) + '</p>'
    + '<p><a href="' + esc(appUrl) + '" style="display:inline-block;background:#ffb000;color:#111;text-decoration:none;font-weight:700;padding:10px 16px;border-radius:8px">Open the planner</a></p>'
    + '<p style="color:#666;font-size:13px">' + esc(why) + '<br>' + esc(stop) + '</p>'
    + '</div>';
  return { subject, text, html };
}

// ---------- main work ----------

async function run({ dry }) {
  const firestore = getDb();
  const timeZone = process.env.TEAM_TZ || DEFAULT_TZ;
  const appUrl = process.env.APP_URL || DEFAULT_APP_URL;
  const today = todayIn(timeZone);
  const earliest = minusDays(today, LOOKBACK_DAYS);
  const counts = { teams: 0, checked: 0, emailed: 0, skipped: 0 };
  const optOutCache = new Map(); // uid -> boolean (true = wants emails)

  async function wantsEmails(uid) {
    if (optOutCache.has(uid)) return optOutCache.get(uid);
    const snap = await firestore.collection('users').doc(uid).get();
    const ok = !(snap.exists && snap.get('emailReminders') === false);
    optOutCache.set(uid, ok);
    return ok;
  }

  const teamsSnap = await firestore.collection('teams').get();
  for (const teamDoc of teamsSnap.docs) {
    if (counts.emailed >= MAX_EMAILS_PER_RUN) break;
    counts.teams++;
    const teamId = teamDoc.id;
    try {
      const team = teamDoc.data() || {};
      const memberUids = Array.isArray(team.memberUids) ? team.memberUids : [];
      const accountMembers = team.members && typeof team.members === 'object' ? team.members : {};

      const planSnap = await teamDoc.ref.collection('plan').doc('main').get();
      if (!planSnap.exists) continue;
      const raw = planSnap.get('data');
      if (typeof raw !== 'string' || !raw) continue;
      const plan = JSON.parse(raw);
      const chartMembers = Array.isArray(plan.members) ? plan.members : [];
      const tasks = Array.isArray(plan.tasks) ? plan.tasks : [];
      const teamName = oneLine(team.name || (plan.team && plan.team.name) || 'your team', 80);

      // chart member id -> list of overdue self-assigned tasks
      const byMember = new Map();
      for (const t of tasks) {
        if (!t || typeof t !== 'object') continue;
        if (t.status === 'done' || t.milestone) continue;
        if (typeof t.end !== 'string' || !DATE_RE.test(t.end)) continue;
        if (!(t.end < today && t.end >= earliest)) continue;
        if (t.id == null || t.claimedBy == null) continue;
        if (!Array.isArray(t.memberIds) || !t.memberIds.includes(t.claimedBy)) continue;
        // Taken after the deadline had already passed: they didn't miss it, so no email.
        if (typeof t.claimedAt === 'string') {
          const at = new Date(t.claimedAt);
          if (!isNaN(at)) {
            let claimedDay;
            try { claimedDay = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at); }
            catch (e) { claimedDay = at.toISOString().slice(0, 10); }
            if (claimedDay > t.end) continue;
          }
        }
        const list = byMember.get(t.claimedBy) || [];
        if (list.some((x) => String(x.id) === String(t.id))) continue; // duplicate task id
        list.push(t);
        byMember.set(t.claimedBy, list);
      }

      for (const [memberId, memberTasks] of byMember) {
        counts.checked += memberTasks.length;
        if (counts.emailed >= MAX_EMAILS_PER_RUN) { counts.skipped += memberTasks.length; continue; }
        try {
          const m = chartMembers.find((x) => x && x.id === memberId);
          const uid = m && typeof m.uid === 'string' ? m.uid : '';
          const entry = uid && memberUids.includes(uid) ? accountMembers[uid] : null;
          const to = entry && typeof entry.email === 'string' ? entry.email.trim() : '';
          if (!to || !to.includes('@') || /[\r\n,;<>]/.test(to)) { counts.skipped += memberTasks.length; continue; }
          if (!(await wantsEmails(uid))) { counts.skipped += memberTasks.length; continue; }

          // De-dupe: skip tasks already emailed for this same end date.
          const refs = memberTasks.map((t) =>
            firestore.collection('reminderLog').doc(safeId(teamId) + '__' + safeId(t.id) + '__' + safeId(memberId)));
          const logs = await firestore.getAll(...refs);
          const fresh = [];
          memberTasks.forEach((t, i) => {
            if (logs[i].exists && logs[i].get('end') === t.end) counts.skipped++;
            else fresh.push({ task: t, ref: refs[i] });
          });
          if (!fresh.length) continue;

          const firstName = oneLine((m && m.name) || entry.name || '', 40).split(' ')[0];
          const mail = buildEmail({
            firstName,
            teamName,
            appUrl,
            tasks: fresh.map(({ task }) => ({ title: task.title || 'Untitled', subsystem: task.category || '', end: task.end })),
          });

          if (dry) { counts.emailed++; continue; }

          await getTransporter().sendMail({
            from: { name: 'Lucky Cats Planner', address: process.env.GMAIL_USER },
            to,
            subject: mail.subject,
            text: mail.text,
            html: mail.html,
          });
          counts.emailed++;

          const batch = firestore.batch();
          const sentAt = admin.firestore.FieldValue.serverTimestamp();
          for (const { task, ref } of fresh) {
            batch.set(ref, { sentAt, to, taskTitle: oneLine(task.title || 'Untitled', 200), end: task.end });
          }
          await batch.commit();
        } catch (err) {
          counts.skipped += memberTasks.length;
          console.error('overdue-reminders: member failed in team ' + teamId + ': ' + errText(err));
        }
      }
    } catch (err) {
      console.error('overdue-reminders: team ' + teamId + ' failed: ' + errText(err));
    }
  }
  return counts;
}

// ---------- handler ----------

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!authorized(req)) {
    res.statusCode = 401;
    res.setHeader('Content-Type', 'application/json');
    return res.end(JSON.stringify({ error: 'unauthorized' }));
  }
  if (req.method !== 'GET') {
    res.statusCode = 405;
    res.setHeader('Allow', 'GET');
    res.setHeader('Content-Type', 'application/json');
    return res.end(JSON.stringify({ error: 'method not allowed' }));
  }

  const url = new URL(req.url || '/', 'http://localhost');
  const dry = url.searchParams.get('dry') === '1';

  if (!dry && (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD)) {
    console.error('overdue-reminders: GMAIL_USER / GMAIL_APP_PASSWORD not set');
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json');
    return res.end(JSON.stringify({ error: 'not configured' }));
  }

  try {
    const counts = await run({ dry });
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json');
    return res.end(JSON.stringify(counts));
  } catch (err) {
    console.error('overdue-reminders: run failed: ' + errText(err));
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json');
    return res.end(JSON.stringify({ error: 'failed' }));
  }
};
