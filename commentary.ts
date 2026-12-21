// Reviewed Gemini 3.1 Flash Lite outputs cached by delivery outcome.
// No network calls on the transaction or gateway path.
const lines: Record<string, string[]> = {
  0: ["No run taken."],
  1: ["A single taken.", "They rotate the strike with one."],
  2: ["Two runs completed.", "A couple of runs added."],
  3: ["They scamper through for three."],
  4: ["That is four runs.", "The ball races away for four."],
  6: ["That has cleared the ropes for six.", "Maximum, six runs."],
  W: ["Bowled him.", "The stumps are rattled, he is bowled."],
  Wd: ["Wide called, one extra added.", "A wide delivery, one run awarded."],
  Nb: [
    "No-ball signaled, free hit coming up.",
    "That is a no-ball, next one is a free hit.",
  ],
  B: ["One bye taken."],
  Lb: ["One leg bye."],
};
export function cachedLine(ball: { seq: number; code: string }) {
  const choices = lines[ball.code];
  return choices[ball.seq % choices.length];
}
