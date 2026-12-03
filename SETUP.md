# Team setup (Windows)

Use this if a teammate already sent you the `.env` and `firebase-key.json` files. If you're setting up from
scratch with your own keys, follow the Quick start in the [README](Readme.md).

## 1. Install (one time, skip what you already have)
- **Python 3.12** from python.org. On the first installer screen, tick **Add Python to PATH**.
- **Node.js 20 LTS** from nodejs.org.
- **GitHub Desktop** and **Google Chrome**.

## 2. Get the code
1. GitHub Desktop → **File → Clone repository → URL**.
2. Paste the repository link and choose an **empty** folder. (A folder that already has files gives the error
   "This folder contains files".)

## 3. Add the two files you were sent
1. Open the cloned folder, then the `backend` folder.
2. Copy in both files:
   - `.env`
   - `firebase-key.json`
3. In File Explorer turn on **View → Show → File name extensions**. Make sure the names are exactly `.env` and
   `firebase-key.json` (not `env.txt` or `firebase-key (1).json`).

## 4. Install and run
1. In the main project folder, double-click **`setup.bat`** and wait for "Done". The first run takes a few minutes.
2. Double-click **`start.bat`**. Two black windows open (backend and frontend). Keep them open while you use the app.
3. The app opens at `http://localhost:5173`. Try the **Text** tab with the demo text.

## 5. Check it's connected
Open `http://localhost:3001/health`. You should see:
- `"anthropic": true`
- `"googleFactCheck": true`
- `"cache": "firebase"` (if it says `sqlite`, `firebase-key.json` is missing or misnamed; the app still works,
  results just aren't shared with the team)

## 6. Chrome extension (optional)
1. Chrome → `chrome://extensions` → turn on **Developer mode**.
2. **Load unpacked** → choose the `frontend\dist` folder.
3. Click the extension's toolbar icon to open the side panel (pin it from the puzzle-piece menu).

## Daily use
- Start: double-click `start.bat`. Stop: close the two black windows.
- After pulling new code in GitHub Desktop, run `setup.bat` again if anyone changed `requirements.txt` or
  `package.json`.

## Rules for the key files
- **Never commit or post** `.env` or `firebase-key.json`. They're in `.gitignore`, so GitHub Desktop won't list them.
  If they ever appear in the changes list, untick them and tell the team.
- Share them only in a private chat.
- Every check is billed to the shared Anthropic account, which has a monthly limit. Don't run large batches (like
  the full benchmark) without asking.

## Troubleshooting
| Problem | Fix |
|---|---|
| `setup.bat` says Python not found | Reinstall Python with **Add Python to PATH** ticked, then run `setup.bat` again |
| The page loads but checks fail | The backend window from `start.bat` was closed or shows an error. Run `start.bat` again |
| "Too many requests" | You hit the per-minute limit. Wait a minute |
| `/health` shows `"anthropic": false` | `.env` isn't in `backend` or is named wrong |
| Extension shows nothing | The backend must be running; reload the extension in `chrome://extensions` |
