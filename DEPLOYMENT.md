# Deploy Krikbuzz Live

The public showcase runs a Vite frontend on Vercel and a single Docker web service on Render with an embedded simulator and PostgreSQL. The Blueprint below describes the separate API, worker, database and Redis compatible Key Value deployment for a distributed environment.

## 1. Deploy the backend on Render

1. Sign in to [Render](https://dashboard.render.com/) and choose **New → Blueprint**.
2. Connect the GitHub repository `Avii-KS/Krikbuzz` and select the branch you want to deploy (usually `main`). Render reads [`render.yaml`](./render.yaml) from the repository root. Review the services before creating them: `krikbuzz-api`, `krikbuzz-worker`, `krikbuzz-db`, and `krikbuzz-cache`.
3. When prompted for `GEMINI_API_KEY`, enter the Gemini key. Keep it in Render’s environment settings; do not add it to GitHub or Vercel.
4. Create the Blueprint. The API and worker build from the repository’s Dockerfile. The API listens on Render’s `PORT`; the worker runs the cricket simulator. The API’s `/api/health` endpoint is the Render health check.
5. Open the API service’s **Settings** and copy its public URL, for example `https://krikbuzz-api.onrender.com`. Check `https://YOUR-API.onrender.com/api/health`; it should return `{"status":"ok"}`. Open the service logs if the first database setup or image build fails.

The app initializes its schema against the Render database on startup. Keep `DATABASE_URL` and `REDIS_URL` set on both the API and worker, and do not set `SCHEMA_READY`. The sample Blueprint uses the database connection string Render supplies. For a public production service, create a dedicated least-privilege PostgreSQL runtime role and use its URL for the API and worker after initial schema provisioning.

The Key Value cache has `ipAllowList: []`, so it has no public IP allow-list entries. The API and worker connect over Render’s private network using its internal connection string.

## 2. Deploy the frontend on Vercel

1. Sign in to [Vercel](https://vercel.com/dashboard) and choose **Add New → Project**.
2. Import `Avii-KS/Krikbuzz` from GitHub. Set the **Root Directory** to the repository root (the folder containing `package.json`). Vercel should detect Vite.
3. Use these build settings if Vercel asks:
   - Framework preset: **Vite**
   - Build command: `npm run build`
   - Output directory: `dist`
   - Install command: `npm ci`
4. Before the first build, add these **Production** environment variables under **Project Settings → Environment Variables**. Replace the example with your actual Render URL and omit a trailing slash:

   | Name | Value |
   | --- | --- |
   | `VITE_API_URL` | `https://YOUR-API.onrender.com` |
   | `VITE_WS_URL` | `wss://YOUR-API.onrender.com` |

   These values are public endpoint addresses, not secrets. Do not put the Gemini key, database URL, or JWT secret in Vercel.

5. Deploy. Copy the production URL Vercel assigns, for example `https://krikbuzz-live.vercel.app`.

The included [`vercel.json`](./vercel.json) serves the SPA entry point on direct visits and page refreshes such as `/match/demo` and `/signup`.

## 3. Allow the Vercel site in the backend

1. In Render, open **krikbuzz-api → Environment** and set `CORS_ORIGINS` to the exact Vercel origin, with no path or trailing slash, for example `https://krikbuzz-live.vercel.app`.
2. Add any additional Vercel domains as a comma-separated list. Each origin must match exactly. Do not use `*`.
3. Set the same `CORS_ORIGINS` value on `krikbuzz-worker` too, then save changes and redeploy the API and worker.

The Vite build embeds `VITE_API_URL` and `VITE_WS_URL`, so if either changes later, update the Vercel Production variables and redeploy the frontend as well.

## 4. Verify the deployed app

1. Open the Vercel URL and confirm the live match score appears and advances.
2. Open `https://YOUR-API.onrender.com/api/health` and `https://YOUR-API.onrender.com/api/matches`; both should return JSON successfully.
3. Create an account, sign in, and try a prediction, chat message, leaderboard, and “Ask the match”.
4. In browser developer tools → **Network**, confirm the API requests go to the Render URL and the `/ws?matchId=demo...` request connects using WebSocket (`101 Switching Protocols`).
5. If the frontend shows a connection error, check the exact Vercel origin in Render’s `CORS_ORIGINS`, then check the API and worker logs. If REST works but live balls do not, confirm `VITE_WS_URL` starts with `wss://` and points to the same Render host.

## Deployment notes

- Keep `.env` local. Never commit API keys, database credentials, or JWT secrets.
- Render’s free services can sleep or have limited persistence/availability. For a continuously live public demo, use plans that stay running and persistent managed data services.
- One simulator worker should run for this match. Do not deploy multiple worker instances unless simulator leadership/election is implemented.
- Deploy the backend first, then set the Vercel endpoint variables and deploy the frontend, then set `CORS_ORIGINS` from the assigned Vercel domain.

## Official platform references

- [Render Blueprint specification](https://render.com/docs/blueprint-spec)
- [Vercel Vite deployment](https://vercel.com/docs/frameworks/frontend/vite)
- [Vercel project build settings](https://vercel.com/docs/builds/configure-a-build)
