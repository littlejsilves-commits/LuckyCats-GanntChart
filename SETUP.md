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

## Good to know

- **No mail server.** "Send invite email" opens the owner's own mail app with a message ready
  to send. The invite itself is stored when you click **Invite**. The person sees it as soon as
  they sign in with that email, even if the email is never sent.
- **Under-13s.** The sign-in screen asks for an age confirmation and won't continue for anyone
  under 13. They're asked to have a parent or guardian sign in instead. Names on the chart
  (Team → members) don't need accounts, so younger teammates can still be on the chart.
- **What's stored about each account.** User ID, display name, lowercase email, and join or
  create timestamps on the teams they belong to. Profile photos are not stored.
- **Home-screen app on iPhone.** Google sign-in uses a full-page redirect there instead of a
  popup. If that doesn't work in your browser, use the email link instead. Email links open in
  Safari, not in the home-screen app. Sign in in Safari, or type the email when asked.
- **Deleting an account** removes the person from their teams and deletes the teams they own.
  If the last sign-in was more than a few minutes ago, they're asked to sign in again first.
