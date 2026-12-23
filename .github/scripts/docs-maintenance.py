"""Apply the reviewed documentation improvements on their scheduled dates."""

from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo


UPDATES = {
    "2026-12-24": (
        "DEPLOYMENT.md",
        "This repository is deployed as a Vite frontend on Vercel and a Docker API plus simulator worker on Render. Render also runs the PostgreSQL database and Redis compatible Key Value service used by both backend processes.",
        "The public showcase runs a Vite frontend on Vercel and a single Docker web service on Render with an embedded simulator and PostgreSQL. The Blueprint below describes the separate API, worker, database and Redis compatible Key Value deployment for a distributed environment.",
        "Clarify showcase and distributed deployment modes",
    ),
    "2026-12-25": (
        "EVALUATION.md",
        "## HTTP contract",
        "For the hosted showcase, open [the live match](https://krikbuzz-mu.vercel.app/match/demo) and check [API health](https://krikbuzz-umvl.onrender.com/api/health) before running remote tests. Allow the free backend time to wake up.\n\n## HTTP contract",
        "Add hosted evaluation entry points",
    ),
    "2026-12-26": (
        "README.md",
        "### Reviewer test login",
        "### Reviewer test login\n\nFor a quick anonymous walkthrough, watch several deliveries, switch to the scorecard, and open Replay Studio. Sign in when you are ready to try predictions and fan chat.",
        "Explain the quick reviewer walkthrough",
    ),
    "2026-12-27": (
        "ARCHITECTURE.md",
        "### Reconnect example",
        "### Reconnect example\n\nA ball sequence number identifies a delivery within the match across simulated innings and cycles. Reconnecting clients use this cursor instead of the displayed over number, which repeats in subsequent innings.",
        "Clarify the replay cursor across innings",
    ),
}


def main():
    today = datetime.now(ZoneInfo("Asia/Kolkata")).date().isoformat()
    update = UPDATES.get(today)
    if update is None:
        print(f"No documentation maintenance scheduled for {today}.")
        return

    filename, before, after, message = update
    path = Path(filename)
    content = path.read_text(encoding="utf-8")
    if after in content:
        print(f"{filename} already contains today's improvement.")
        return
    if content.count(before) != 1:
        raise SystemExit(f"Expected exactly one matching passage in {filename}.")

    path.write_text(content.replace(before, after, 1), encoding="utf-8")
    Path("/tmp/krikbuzz-docs-message").write_text(message, encoding="utf-8")
    print(f"Updated {filename}: {message}")


if __name__ == "__main__":
    main()
