type V = [number, number, number];
const clamp = (x: number) => Math.min(1, Math.max(x, 0));
const colors: Record<string, string> = {
  W: "#ff6b66",
  4: "#59fbe0",
  6: "#c4ff54",
};
export function scene(
  canvas: HTMLCanvasElement,
  code: string,
  reduced: boolean,
  sound?: AudioContext,
) {
  const c = canvas.getContext("2d")!;
  const wicket = code === "W",
    six = code === "6",
    accent = colors[code];
  const w = 480,
    h = 320;
  canvas.width = w * 1.5;
  canvas.height = h * 1.5;
  c.scale(1.5, 1.5);
  function dot(
    x: number,
    y: number,
    r: number,
    color: string | CanvasGradient,
    ratio = 1,
  ) {
    c.fillStyle = color;
    c.beginPath();
    c.ellipse(x, y, r, r * ratio, 0, 0, Math.PI * 2);
    c.fill();
  }
  function stroke(
    x: number,
    y: number,
    X: number,
    Y: number,
    width: number,
    color: string | CanvasGradient,
  ) {
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(X, Y);
    c.lineWidth = width;
    c.strokeStyle = color;
    c.stroke();
  }
  const back = document.createElement("canvas");
  back.width = canvas.width;
  back.height = canvas.height;
  const sky = c.createLinearGradient(0, 0, 0, 320);
  ["#07122c", "#292766", "#0c4854", "#0a4834", "#073126"].forEach((a, i) =>
    sky.addColorStop([0, 0.28, 0.5, 0.51, 1][i], a),
  );
  c.fillStyle = sky;
  c.fillRect(0, 0, w, h);
  let seed = 31;
  function rand() {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  }
  for (let x = 0; x < 480; x++) {
    const y = 74 + 34 * Math.sin((Math.PI * x) / 480);
    stroke(x, y, x, 165, 1.5, "#10182c");
    for (let i = 0; i < 9; i++)
      dot(
        x,
        y + rand() * (165 - y),
        rand() * 1.3,
        ["#7c8db0", "#cfaa71", "#55b69e", "#ffffff88"][i % 4],
      );
    dot(x, y, 1, "#9bb9ff");
  }
  for (const x of [55, 425]) {
    stroke(x, 48, x, 108, 4, "#495e88");
    const haze = c.createRadialGradient(x, 44, 2, x, 44, 100);
    haze.addColorStop(0, "#f4ffff");
    haze.addColorStop(1, "#52beff00");
    dot(x, 44, 100, haze);
    for (let a = -3; a <= 3; a++)
      for (let b = -1; b <= 1; b++) dot(x + a * 7, 44 + b * 7, 2.7, "white");
  }
  for (let y = 165; y < h; y += 1)
    if (Math.floor(600 / (y - 140)) % 2) stroke(0, y, w, y, 1, "#acff990e");
  for (let i = 0; i < 3000; i++)
    dot(rand() * w, 165 + rand() * 155, rand(), "#b2ffac24");
  back.getContext("2d")!.drawImage(canvas, 0, 0);
  let frame = 0,
    played = false;
  const start = performance.now();
  function paint(time: number) {
    const t = reduced ? 1.58 : (time - start) / 1000;
    const hit = wicket ? 0.62 : 1.04,
      dt = Math.max(0, t - hit);
    c.save();
    c.drawImage(back, 0, 0, w, h);
    const shake = reduced ? 0 : Math.sin(dt * 95) * Math.exp(-dt * 14) * 7;
    c.translate(shake, -shake * 0.45);
    if (sound && !played && t >= hit) {
      played = true;
      cheer(sound, wicket);
    }
    // World coordinates in metres. The camera orbits the delivery at impact.
    const angle = wicket ? -0.39 + clamp(t / 1.7) * 0.62 : 0.06;
    const sin = Math.sin(angle),
      cos = Math.cos(angle);
    function project([x, y, z]: V) {
      const depth = (wicket ? 2.25 : 6) + cos * z + sin * x;
      const scale = (wicket ? 490 : 430) / Math.max(0.15, depth);
      return {
        x: (wicket ? 291 : 240) + (cos * x - sin * z) * scale,
        y: (wicket ? 129 : 130) + ((wicket ? 0.57 : 1.65) - y) * scale,
        k: scale,
      };
    }
    function line(p: V, q: V, r: number, color: string) {
      const a = project(p),
        b = project(q);
      stroke(a.x, a.y, b.x, b.y, (r * (a.k + b.k)) / 2, color);
    }
    function surface(points: V[], fill: string) {
      c.beginPath();
      points.forEach((v) => {
        let a = project(v);
        c.lineTo(a.x, a.y);
      });
      c.closePath();
      c.fillStyle = fill;
      c.fill();
    }
    function pole(p: V, q: V, r: number) {
      const a = project(p),
        b = project(q),
        width = r * (a.k + b.k) * 0.5;
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      c.save();
      c.translate(a.x, a.y);
      c.rotate(ang);
      const grad = c.createLinearGradient(0, -width / 2, 0, width / 2);
      ["#80552c", "#fff6bb", "#ffce77", "#ad682d"].forEach((v, i) =>
        grad.addColorStop(i / 3, v),
      );
      c.lineCap = "round";
      stroke(0, 0, Math.hypot(b.x - a.x, b.y - a.y), 0, width, grad);
      c.restore();
    }
    if (wicket) {
      surface(
        [
          [-1, 0, -0.7],
          [1, 0, -0.7],
          [1, 0, 2.2],
          [-1, 0, 2.2],
        ],
        "#ac8150",
      );
      for (let i = 0; i < 380; i++)
        dot((i * 113) % 480, 193 + ((i * 71) % 130), 0.85, "#603f2e66");
      line([-1, 0, 0], [1, 0, 0], 0.022, "white");
      for (let i = -1; i <= 1; i++) {
        const x = i * 0.104,
          tilt = Math.min(1.54, dt * (i ? 0.22 : 4.6));
        const end: V = [
          x + (i ? i : 1) * Math.sin(tilt) * 0.52,
          0.71 * Math.cos(tilt),
          0.49 * Math.sin(tilt),
        ];
        line([x, 0, 0], [end[0] + 0.24, 0, end[2] + 0.42], 0.04, "#3d151455");
        pole([x, 0, 0], end, 0.038);
        line(
          [x, 0, 0],
          [x + (end[0] - x) * 0.3, end[1] * 0.3, end[2] * 0.3],
          0.041,
          "#ff643e",
        );
      }
      for (const i of [-1, 1]) {
        const x = i * (0.052 + dt * 0.95),
          y = Math.max(0.02, 0.74 + dt * (i === 1 ? 1.35 : 1) - dt * 2.65),
          z = dt * 0.75;
        const dx = 0.05 * Math.cos(dt * 18),
          dy = 0.05 * Math.sin(dt * 18);
        pole([x - dx, y - dy, z], [x + dx, y + dy, z], 0.024);
      }
    } else {
      for (let i = -10; i < 10; i++) {
        const a = i * 0.078,
          b = (i + 1) * 0.078;
        const left: V = [Math.sin(a) * 6, 0, Math.cos(a) * 6],
          right: V = [Math.sin(b) * 6, 0, Math.cos(b) * 6];
        line(left, right, 0.13, i % 2 ? "#fff7dd" : "#ff7751");
      }
      c.font = "bold 12px Arial";
      c.fillStyle = "#fff";
      c.fillText("BOUNDARY", 367, 209);
    }
    function path(u: number): V {
      if (wicket) {
        const a = clamp(u / hit),
          d = Math.max(0, u - hit);
        return [
          -0.16 * (1 - a) - 0.79 * d,
          d
            ? Math.max(0.04, 0.42 + 0.25 * d - 1.9 * d * d)
            : 0.42 + 0.32 * (1 - a) - 0.15 * Math.sin(a * Math.PI),
          -1.69 * (1 - a) + 1.1 * d,
        ];
      }
      const f = clamp(u / 1.38);
      return [
        -1.3 + 3.85 * f,
        six
          ? 0.23 + 9 * f - 6.4 * f * f
          : 0.09 + Math.abs(Math.sin(f * 11)) * 0.51 * (1 - f),
        -1.45 + 10 * f,
      ];
    }
    const pos = path(t),
      ball = project(pos),
      shadow = project([pos[0], 0, pos[2]]);
    dot(shadow.x, shadow.y, ball.k * (wicket ? 0.052 : 0.15), "#0007", 0.33);
    for (let j = 18; j > 0; j--) {
      const a = project(path(Math.max(0, t - j * 0.009)));
      c.globalAlpha = (1 - j / 19) * 0.52;
      dot(a.x, a.y, (1 - j / 21) * a.k * (wicket ? 0.038 : 0.12), accent);
    }
    c.globalAlpha = 1;
    const r = ball.k * (wicket ? 0.04 : 0.135);
    c.save();
    c.translate(ball.x, ball.y);
    c.rotate(t * 15);
    const leather = c.createRadialGradient(-r * 0.36, -r * 0.45, 0.01, 0, 0, r);
    leather.addColorStop(0, "#fff");
    leather.addColorStop(0.35, "#ff7354");
    leather.addColorStop(1, "#91092b");
    dot(0, 0, r, leather);
    c.strokeStyle = "#ffecbf";
    c.lineWidth = 1.4;
    c.beginPath();
    c.ellipse(0, 0, r * 0.36, r * 0.96, 0, 0, Math.PI * 2);
    c.stroke();
    c.restore();
    if (t >= hit) {
      for (let j = 0; j < 48; j++) {
        const a = j * 2.4,
          v = 75 + ((j * 139) % 300),
          age = dt * (1 + (j % 3) * 0.15);
        c.globalAlpha = clamp(1.3 - age);
        const x = (wicket ? 290 : 280) + Math.cos(a) * v * age,
          y = (wicket ? 155 : 135) + Math.sin(a) * v * age + 146 * age * age;
        stroke(
          x,
          y,
          x + Math.cos(a) * 8,
          y + Math.sin(a) * 8,
          3,
          j % 2 ? accent : "white",
        );
      }
      c.globalAlpha = 1;
      c.translate(wicket ? 132 : 142, 148);
      c.scale(1 + Math.sin(clamp(dt / 0.27) * Math.PI) * 0.15, 1);
      c.textAlign = "center";
      c.shadowColor = "#020710";
      c.shadowBlur = 18;
      c.fillStyle = accent;
      c.font = "italic 1000 " + (wicket ? 91 : 155) + "px Arial";
      c.fillText(wicket ? "OUT" : code, 27, wicket ? 25 : 48);
      c.font = "bold 18px Arial";
      c.fillStyle = "white";
      c.fillText(
        wicket ? "B O W L E D" : six ? "S I X" : "F O U R",
        23,
        wicket ? 55 : 77,
      );
    }
    c.restore();
    if (!reduced && t < 2.08) frame = requestAnimationFrame(paint);
  }
  frame = requestAnimationFrame(paint);
  return () => cancelAnimationFrame(frame);
}
function cheer(audio: AudioContext, wicket: boolean) {
  const t = audio.currentTime,
    buffer = audio.createBuffer(1, audio.sampleRate, audio.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  for (const [offset, hz, level, duration] of [
    [0, 2400, 0.26, 0.085],
    [0.05, 590, 0.08, 0.87],
    [0.12, 1150, 0.05, 0.82],
  ]) {
    const source = audio.createBufferSource(),
      filter = audio.createBiquadFilter(),
      volume = audio.createGain();
    source.buffer = buffer;
    filter.type = "bandpass";
    filter.frequency.value = wicket ? hz * 1.2 : hz;
    volume.gain.setValueAtTime(0.001, t + offset);
    volume.gain.linearRampToValueAtTime(level, t + offset + duration * 0.15);
    volume.gain.exponentialRampToValueAtTime(0.001, t + offset + duration);
    source.connect(filter).connect(volume).connect(audio.destination);
    source.start(t + offset);
  }
}
