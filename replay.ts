import { fresh, play, type State } from "./engine";
export type Delivery = ReturnType<typeof play> & { gatewayAt?: number };
export const special = (code: string) => ["W", "4", "6"].includes(code);
export function forks(feed: Delivery[]) {
  return feed.flatMap((ball, index) => {
    const prev = feed[index + 1];
    if (!prev || prev.seq + 1 !== ball.seq || !ball.legalDelivery) return [];
    const before =
      prev.innings === ball.innings
        ? prev.score
        : fresh(ball.innings, ball.score.target, prev.seq);
    const rest = feed
      .slice(0, index)
      .reverse()
      .filter((b) => b.innings === ball.innings && b.over === ball.over);
    return [{ ball, before, rest, actual: rest.at(-1)?.score || ball.score }];
  });
}
export type Fork = ReturnType<typeof forks>[number];
export function change(f: Fork, code: string) {
  let state = play(f.before, code).score;
  for (const b of f.rest) {
    if (state.done) break;
    state = play(state, b.code).score;
  }
  return state;
}
export function outcome(s: State) {
  if (s.done) return s.result;
  if (s.target) return s.target - s.runs + " needed from " + (120 - s.legal);
  return (s.legal ? (6 * s.runs) / s.legal : 0).toFixed(2) + " runs per over";
}
