# Lucky Cats Planner — Firebase setup

The planner is a static site (`index.html`). Sign-in, teams and sharing use the Firebase
project **luckycats-ganntchart** (its config is already in `index.html`). You only need the
Firebase console in a web browser — no command-line tools.

Open <https://console.firebase.google.com/> and choose **luckycats-ganntchart**.

## 1. Turn on Google sign-in

1. Go to **Build → Authentication**. If you see **Get started**, click it.
2. Open the **Sign-in method** tab and click **Add new provider → Google**.
3. Switch **Enable** on, pick a **Project support email**, and click **Save**.

## 2. Turn on email-link (passwordless) sign-in

1. Still on **Authentication → Sign-in method**, click **Add new provider → Email/Password**.
   (If it's already listed, click the pencil icon to edit it.)
2. Switch **Email/Password** on.
3. Switch **Email link (passwordless sign-in)** on as well.
4. Click **Save**.

Firebase sends the sign-in emails itself. You can change the email wording under
**Authentication → Templates**.

## 3. Allow your website's domain

1. Go to **Authentication → Settings → Authorized domains**.
2. Click **Add domain** and add the domain the site is hosted on, without `https://` or a path.
   For GitHub Pages that's `<your-github-username>.github.io`.
   If you use a custom domain, add that too.
3. `localhost` and `luckycats-ganntchart.firebaseapp.com` are usually already listed. Leave them.

If you skip this step, signing in fails with "Sign-in isn't enabled for this website yet".

## 4. Publish the security rules

1. Go to **Build → Firestore Database → Rules**.
2. Delete everything in the editor and paste in the whole of [`firestore.rules`](firestore.rules)
   from this repo.
3. Click **Publish**.

These rules make sure that:

- only members of a team can read or edit its planner,
- only the team owner can rename the team, invite or remove people, or change or turn off the
  invite link,
- people can join only by accepting an email invite (sent to their verified email) or by using
  the current invite link, and a removed person can't use the link to get back in,
- nobody can make themselves owner or add anyone except themselves.

**The old team-code planners.** Documents under `planners/{code}` from the team-code version
stay in the database, but now they're **read-only and can only be opened by a signed-in user
who types the exact code** (in **Create a team → Import from old team code**). Nobody can
change or list them any more. Once everyone has moved over, you can delete the `planners`
collection in **Firestore Database → Data**. This is optional.

## 5. Moving to accounts (once, for the team)

1. One person (usually the coach or captain) opens the site, signs in and picks **Create a team**.
   - Choose **Start with the planner saved on this device** if this browser already has the
     team's planner, or **Import from old team code** and type the old code.
2. In **People & invites**, either invite each person's email, or turn on the **invite link**
   and share it (Copy link, Share…, or Send invite email).
3. Teammates open the site, sign in, and tap **Accept**.

## 6. Deadline reminder emails

Once a day the website checks every team's planner. If someone **took a task themselves**
(claimed it) and its deadline passed in the last 14 days without it being marked done, they
get one friendly email about it. Each person gets at most one email per task (a new one only
if the deadline is moved and missed again). Anyone can turn these off in the planner under
**your account → deadline emails**.

This part runs on **Vercel** (where the site is hosted), not in Firebase. You need to do the
steps below once. It takes about 15 minutes. Ask an adult (coach or parent) to help if you
haven't used these sites before.

> **Keep secrets secret.** In these steps you'll handle a Gmail App Password, a Firebase key
> file and a "cron secret". Never paste them into chat, email, GitHub, a document, or the
> planner. They only go into Vercel's **Environment Variables** page.

### a. Get a Gmail App Password

1. Pick the Gmail account the emails should come from. A team account
   (for example `luckycats.robotics@gmail.com`) is best, not someone's personal email.
2. Sign in to that account and go to <https://myaccount.google.com/security>.
3. Under **How you sign in to Google**, turn on **2-Step Verification** (Google requires this
   before you can make an App Password).
4. Go to <https://myaccount.google.com/apppasswords>.
5. Type a name like `Lucky Cats Planner` and click **Create**.
6. Google shows a 16-letter password. Copy it (you can leave out the spaces). You'll paste it
   into Vercel in step c. You can't see it again later, but you can always make a new one.

### b. Get a Firebase service-account key

This key lets the daily job read the planners. It's very powerful, so be careful with it.

1. Open <https://console.firebase.google.com/> and choose **luckycats-ganntchart**.
2. Click the gear icon next to **Project Overview** → **Project settings**.
3. Open the **Service accounts** tab.
4. Click **Generate new private key**, then **Generate key**. A `.json` file downloads.
5. **Never commit this file to GitHub and never share it.** (The repo's `.gitignore` blocks
   the usual file names, but don't put it in the project folder at all.)

### c. Add the settings in Vercel

1. Open <https://vercel.com/dashboard> and click the **luckycats-ganntchart** project.
2. Go to **Settings → Environment Variables**.
3. Add each of these (Name, then Value). Leave the environments ticked as **Production**
   (Preview and Development are optional). Click **Save** after each one.

   | Name | Value |
   |---|---|
   | `FIREBASE_SERVICE_ACCOUNT` | Open the downloaded `.json` file in a text editor (Notepad, TextEdit), select **everything**, and paste it in. |
   | `GMAIL_USER` | The Gmail address from step a, like `luckycats.robotics@gmail.com`. |
   | `GMAIL_APP_PASSWORD` | The 16-letter App Password from step a. |
   | `CRON_SECRET` | A long random string, at least 32 characters. The easiest way is a password manager's "generate password" button (letters and numbers only). You don't need to remember it. |
   | `TEAM_TZ` *(optional)* | Your time zone, used to decide what "today" is. Default `America/New_York`. Others: `America/Chicago`, `America/Denver`, `America/Los_Angeles`. |
   | `APP_URL` *(optional)* | The planner link put in the email. Default `https://luckycats-ganntchart.vercel.app/`. |

### d. Redeploy

New settings only take effect after a new deployment.

1. In the project, open the **Deployments** tab.
2. On the newest deployment, click the **⋯** menu → **Redeploy** → **Redeploy**.
3. Wait until it says **Ready**.

### e. Check that it's set up

1. Go to **Settings → Cron Jobs**. You should see `/api/overdue-reminders` with the schedule
   `0 13 * * *`. That means every day at 13:00 UTC (8 or 9 a.m. on the US East Coast).
2. To test it now, click **Run** next to it. Then open the **Logs** tab and check for
   errors. If nobody has a missed deadline right now, nothing is sent, and that's normal.
3. If you open `https://luckycats-ganntchart.vercel.app/api/overdue-reminders` in a browser
   you'll get `{"error":"unauthorized"}`. **That's on purpose.** Only Vercel's scheduler knows
   the `CRON_SECRET`, so nobody else can trigger emails.

### f. Clean up

1. **Delete the downloaded `.json` key file** from your computer (and empty the Trash or
   Recycle Bin). Vercel has its copy now.
2. If you ever think the key leaked, go back to **Firebase → Project settings → Service
   accounts**, click **Manage service account permissions**, delete that key, make a new one,
   and update `FIREBASE_SERVICE_ACCOUNT` in Vercel (then redeploy).

### g. Re-publish the security rules

`firestore.rules` changed (it now lets each person save their own "deadline emails" switch),
so do **step 4** again: paste the whole file into **Firestore Database → Rules** and click
**Publish**.

### Good to know about reminders

- **It's free.** Firebase stays on the free **Spark** plan, because the daily job runs on
  Vercel, not in Firebase Cloud Functions. Vercel's free Hobby plan allows one run per day.
- **Gmail's limit** is about 500 emails a day. The job sends at most 200 per run, which is
  far more than a team needs.
- **Who gets emails.** Everyone on the chart is a team account (chart member `id` = `uid` =
  their Firebase user ID), so reminders go to people still on the team, and only for tasks they took themselves. Tasks someone else assigned to them,
  milestones, and finished tasks never send email.
- **The log.** To avoid repeats, the job saves a small record in `reminderLog` in Firestore
  (team, task, email address, deadline, time sent). The website itself can't read it.
- **Emails going to spam?** Ask people to mark the first one "Not spam", or add the team
  Gmail to their contacts.

## Good to know

- **Invite emails don't use a mail server.** "Send invite email" opens the owner's own mail app with a message ready
  to send. The invite itself is stored when you click **Invite**. The person sees it as soon as
  they sign in with that email, even if the email is never sent.
- **Under-13s.** The sign-in screen asks for an age confirmation and won't continue for anyone
  under 13. They're asked to have a parent or guardian sign in instead. Everyone on the chart
  signs in with their own account; the chart's member list comes from the team's accounts.
- **What's stored about each account.** User ID, display name, lowercase email, profile
  picture (`photo` in the team's member entry: their Google picture link by default, or a small
  uploaded image under 30 KB; removable any time), join or create timestamps on the teams they
  belong to, and the `users/{uid}` reminder setting.
- **Publish the updated `firestore.rules` before deploying the new site.** Joining, creating a
  team and editing your profile now write a `photo` field, which the old rules reject.
- **Home-screen app on iPhone.** Google sign-in uses a full-page redirect there instead of a
  popup. If that doesn't work in your browser, use the email link instead. Email links open in
  Safari, not in the home-screen app. Sign in in Safari, or type the email when asked.
- **Deleting an account** removes the person from their teams and deletes the teams they own.
  If the last sign-in was more than a few minutes ago, they're asked to sign in again first.

## 7. Install as a home-screen app (free)

The planner is a web app you can add to your home screen. It gets its own icon, opens full screen, and
updates automatically whenever new code is pushed.

- **iPhone / iPad:** open the site in **Safari** → tap **Share** → **Add to Home Screen** → **Add**.
  Sign in once in Safari first (email sign-in links always open in Safari).
- **Android:** open it in Chrome → **⋮** → **Install app** (or **Add to Home screen**).
- **Mac / PC (Chrome or Edge):** click the install icon at the right end of the address bar.
