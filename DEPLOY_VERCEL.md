# Deploying to Vercel

This app is an Express + MongoDB server. On Vercel it runs as a **serverless
function** (see `api/index.js` and `vercel.json`). Follow these steps exactly —
the `events.find() buffering timed out` error means the database was not
connected, almost always due to a missing/wrong `MONGO_URI` or Atlas network
rules.

## 1. Use MongoDB Atlas (not localhost)
`localhost` does not exist on Vercel. Create a free cluster at
https://cloud.mongodb.com and get a connection string like:
```
mongodb+srv://USER:PASSWORD@cluster0.xxxxx.mongodb.net/event_booking?retryWrites=true&w=majority
```
In Atlas → **Network Access**, add `0.0.0.0/0` (allow from anywhere) so Vercel's
dynamic IPs can connect.

## 2. Set Environment Variables in Vercel
Vercel Dashboard → your project → **Settings → Environment Variables**. Add:

| Key | Value |
|---|---|
| `MONGO_URI` | your Atlas `mongodb+srv://...` string |
| `JWT_SECRET` | a long random string |
| `JWT_EXPIRES_IN` | `7d` |
| `NODE_ENV` | `production` |
| `APP_BASE_URL` | your deployed URL, e.g. `https://event-booking-api-lake.vercel.app` |
| `CORS_ORIGIN` | same deployed URL (or `*`) |
| `ADMIN_NAME` / `ADMIN_EMAIL` / `ADMIN_PASSWORD` | for the seed admin |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` | your Razorpay test keys (optional) |

`APP_BASE_URL` **must** be your Vercel URL — the Razorpay payment callback and QR
ticket links are built from it. After adding/changing env vars, **redeploy**.

## 3. Seed the admin (one time)
Atlas is remote, so run the seed from your machine pointing at Atlas:
```
MONGO_URI="your-atlas-uri" npm run seed:admin
```
(or add a user in Atlas and set role: "admin").

## 4. Known Vercel limitation — file uploads
Vercel's filesystem is read-only (except `/tmp`), so **event image and avatar
uploads to local disk do not persist** in production. Everything else works.
For production uploads, switch `src/middlewares/upload.js` to cloud storage
(Cloudinary or AWS S3). Locally (`npm run dev`) uploads work normally.

## 5. Redeploy
Push to your connected Git repo (or `vercel --prod`). Open the URL — `/events`
should now load from Atlas without the 500.
