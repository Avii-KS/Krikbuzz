export const buckets = ["0-5", "6-10", "11+"];
export function points(b: string, r: number) {
  return [10, 3, 0][
    Math.abs(buckets.indexOf(b) - (r <= 5 ? 0 : r <= 10 ? 1 : 2))
  ];
}
export function fresh(id = 1, target = 0, seq = 0) {
  return {
    id,
    target,
    seq,
    runs: 0,
    wickets: 0,
    legal: 0,
    a: 0,
    b: 1,
    extras: 0,
    overRuns: 0,
    done: false,
    result: "",
    free: false,
    bat: Array.from({ length: 11 }, () => ({ runs: 0, balls: 0, out: "" })),
    bowl: Array.from({ length: 5 }, () => ({ runs: 0, balls: 0, wickets: 0 })),
  };
}
export type State = ReturnType<typeof fresh>;
export const outcomes = [
  "0",
  "1",
  "2",
  "3",
  "4",
  "6",
  "Wd",
  "Nb",
  "B",
  "Lb",
  "W",
];
export function draw(weights = [32, 32, 9, 1, 11, 5, 3, 1, 1, 1, 4]) {
  if (
    weights.length !== outcomes.length ||
    weights.some((w) => !Number.isFinite(w) || w < 0) ||
    !weights.some(Boolean)
  )
    throw Error("Invalid delivery weights");
  let n = Math.random() * weights.reduce((a, b) => a + b, 0);
  return outcomes[weights.findIndex((w) => (n -= w) < 0)];
}
export function play(prev: State, code: string) {
  if (prev.done || !outcomes.includes(code)) throw Error("Invalid delivery");
  let s = structuredClone(prev);
  const over = Math.floor(s.legal / 6) + 1,
    batter = s.a,
    bowler = (over - 1) % 5,
    bat = s.bat[batter],
    arm = s.bowl[bowler];
  const legal = !["Wd", "Nb"].includes(code),
    bye = ["B", "Lb"].includes(code);
  if (s.free && code === "W") code = "0";
  const wicket = code === "W",
    runs = Number(code) || 0,
    extra = Number(!legal || bye),
    total = runs + extra;
  s.seq++;
  s.runs += total;
  s.overRuns += total;
  s.extras += extra;
  bat.runs += runs;
  if (code !== "Wd") bat.balls++;
  if (!bye) arm.runs += total;
  if (legal) {
    arm.balls++;
    s.legal++;
    s.free = false;
  }
  if (code === "Nb") s.free = true;
  if (wicket) {
    arm.wickets++;
    bat.out = "Bowled";
    s.wickets++;
    if (s.wickets < 10) s.a = s.wickets + 1;
  }
  function rotate() {
    [s.a, s.b] = [s.b, s.a];
  }
  if (runs % 2 || bye) rotate();
  const end = legal && s.legal % 6 === 0,
    overRuns = s.overRuns;
  if (end) {
    rotate();
    s.overRuns = 0;
  }
  s.done =
    s.legal === 120 || s.wickets === 10 || (s.target > 0 && s.runs >= s.target);
  if (s.done)
    s.result = !s.target
      ? "Mumbai need " + (s.runs + 1)
      : s.runs >= s.target
        ? "Mumbai win by " + (10 - s.wickets) + " wickets"
        : s.runs === s.target - 1
          ? "Match tied"
          : "Delhi win by " + (s.target - 1 - s.runs) + " runs";
  return {
    type: "ball",
    seq: s.seq,
    innings: s.id,
    over,
    ball: (prev.legal % 6) + 1,
    batter,
    bowler,
    code,
    runs,
    extras: extra,
    wicket,
    legalDelivery: legal,
    overRuns,
    end,
    score: s,
    text:
      (
        {
          W: "Bowled! The stumps go flying.",
          Wd: "Wide, one extra. Bowl again.",
          Nb: "No ball. Free hit coming up.",
          B: "A bye sneaks through.",
          Lb: "One off the pads.",
          0: "Dot ball. No room to score.",
          4: "Four! Away to the rope.",
          6: "Six! Clears the boundary.",
        } as Record<string, string>
      )[code] ||
      runs + " run" + (runs === 1 ? "" : "s") + " between the wickets.",
  };
}
export function windowFor(s: State) {
  return !s.done && s.legal < 114
    ? s.id + "-" + (Math.floor(s.legal / 6) + 2)
    : null;
}
