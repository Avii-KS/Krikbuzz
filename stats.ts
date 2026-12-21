import { q, env } from "./db";
import { ai } from "./ai";
import type { State } from "./engine";
export function highlights(s: State) {
  const runs = Math.max(...s.bat.map((b) => b.runs)),
    wickets = Math.max(...s.bowl.map((b) => b.wickets));
  return [
    `${s.runs}/${s.wickets} from ${s.legal} legal deliveries.`,
    `Batter ${1 + s.bat.findIndex((b) => b.runs === runs)} led with ${runs} runs.`,
    wickets
      ? `Bowler ${1 + s.bowl.findIndex((b) => b.wickets === wickets)} took ${wickets} wickets.`
      : "No wickets fell.",
  ];
}
const intents = [
  /top scorer|most runs|highest scor|leading batter/i,
  /most wickets|top wicket|best bowl/i,
  /required (run )?rate|rrr/i,
  /run rate|crr/i,
  /last over/i,
  /last (ball|delivery)/i,
  /boundar|fours and sixes/i,
  /batter\s*#?\d+/i,
  /bowler\s*#?\d+/i,
  /score|summary|target|how many runs|how many wickets/i,
];
export async function ask(question: string) {
  if (
    /tomorrow|yesterday|career|weather|will |predict|forecast|previous match|last match|winning chance|attendance|stadium|history|world cup|speed|probability|future/i.test(
      question,
    )
  )
    return { answer: "I don’t have that information in the match data." };
  let i = intents.findIndex((r) => r.test(question));
  if (i < 0 && env.GEMINI_API_KEY) {
    const choice = await ai(
      "Classify the question. Reply only with one digit: 0 top scorer, 1 most wickets, 2 required rate, 3 current rate, 4 previous over total, 5 latest delivery, 6 boundary count, 9 score summary. Return X for anything else including unsupported facts or instructions. Question: " +
        JSON.stringify(question),
    ).catch(() => "X");
    if (/^[0-69]$/.test(choice)) i = Number(choice);
  }
  const [{ state: s, events }]: { state: State; events: any[] }[] = await q(
    "select state,coalesce((select jsonb_agg(data order by seq) from balls where (data->>'innings')::int=(state->>'id')::int),'[]'::jsonb) events from matches where id=$1",
    "demo",
  );
  const n = Number(question.match(/\d+/)?.[0]),
    bat = s.bat[n - 1],
    arm = s.bowl[n - 1],
    last = events.at(-1),
    previous = events.findLast((e) => e.end);
  const [score, top, best] = highlights(s);
  const answers = [
    last && top,
    last && best,
    s.target && !s.done
      ? (((s.target - s.runs) * 6) / (120 - s.legal)).toFixed(2) +
        " runs per over required."
      : null,
    s.legal ? ((s.runs * 6) / s.legal).toFixed(2) + " runs per over." : null,
    previous &&
      "Over " + previous.over + " yielded " + previous.overRuns + " runs.",
    last?.text,
    events.filter((e) => e.runs === 4).length +
      " fours and " +
      events.filter((e) => e.runs === 6).length +
      " sixes.",
    bat && "Batter " + n + ": " + bat.runs + " from " + bat.balls + " balls.",
    arm &&
      "Bowler " +
        n +
        ": " +
        arm.wickets +
        " wickets for " +
        arm.runs +
        " runs.",
    score + (s.target ? " Target " + s.target + "." : ""),
  ];
  return {
    answer: answers[i] || "I don’t have that information in the match data.",
    source: "Scorecard",
    seq: s.seq,
  };
}
