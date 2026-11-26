# Harper's Flex Points

A tiny web app for tracking Harper's flex points on two phones.
Give +1 / +2 / +5, spend −5 / −10 / −20, with undo and a shared history.

- Hosted on GitHub Pages (plain static files, no build step).
- Points sync through Firebase (Firestore + email/password sign-in).

## Files
- `index.html`, `style.css`, `app.js`: the app
- `firebase-config.js`: the Firebase web config (not secret)
- `firestore.rules`: paste into Firebase console → Firestore → Rules
- `manifest.webmanifest`, `sw.js`, `icons/`: home-screen app support

## How the data works
Every tap is one document in `events` (`{t, delta, kind, by}`); the balance is their sum.
When the history passes 400 entries the oldest are folded into `meta/checkpoint`
(`{balance, upTo}`) so the app stays fast. Names live in `people/{uid}`.
