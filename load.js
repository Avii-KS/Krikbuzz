import ws from "k6/ws";
import { check } from "k6";
import { Rate } from "k6/metrics";
const contiguous = new Rate("contiguous");
export const options = {
  vus: 50,
  duration: "1m",
  thresholds: { contiguous: ["rate==1"], checks: ["rate>0.99"] },
};
export default function () {
  let count = 0;
  const r = ws.connect(
    __ENV.WS_URL || "ws://127.0.0.1:3020/ws?matchId=demo&since=0",
    {},
    (s) => {
      s.on("message", (msg) => {
        const e = JSON.parse(msg);
        if (e.type === "ball") contiguous.add(e.seq === ++count);
      });
      s.setTimeout(() => s.close(), 15000);
    },
  );
  check(r, {
    connected: (r) => r.status === 101,
    "received deliveries": () => count > 0,
  });
}
