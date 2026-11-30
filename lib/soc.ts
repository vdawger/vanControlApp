const CELLS = 16;
const PACK_OHMS = 0.025;

const REST_CURVE: [cellVolts: number, soc: number][] = [
  [2.8, 0],
  [3.0, 5],
  [3.1, 10],
  [3.2, 20],
  [3.22, 30],
  [3.25, 40],
  [3.26, 50],
  [3.27, 60],
  [3.3, 70],
  [3.32, 80],
  [3.35, 90],
  [3.4, 100],
];

export function voltageSoc(volts: number | undefined, amps: number | undefined): number | undefined {
  if (volts === undefined || volts <= 0) return undefined;
  const cell = (volts - (amps ?? 0) * PACK_OHMS) / CELLS;
  const first = REST_CURVE[0];
  const last = REST_CURVE[REST_CURVE.length - 1];
  if (cell <= first[0]) return first[1];
  if (cell >= last[0]) return last[1];
  const upper = REST_CURVE.findIndex(([v]) => v >= cell);
  const [v0, s0] = REST_CURVE[upper - 1];
  const [v1, s1] = REST_CURVE[upper];
  const soc = s0 + ((cell - v0) / (v1 - v0)) * (s1 - s0);
  return Math.round(soc / 5) * 5;
}
