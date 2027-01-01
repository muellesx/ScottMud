// Weapons, armour and foes, worked out together.
//
// Each thing the game says ties two or three hidden numbers to each other: a weapon's worth its to-hit times its
// penetration; a comparison two weapons' to-hits, and their penetrations; a blow the weapon's penetration and the
// foe's maximum hit points. Taken one at a time each needs the other already known. Taken together they hold each
// other in place: forty foes whose constitution was compared fix the scale for every weapon used on them, those
// weapons fix the hit points of foes never compared, and so on.
//
// In logs every one of those ties is a sum, so it's a weighted least squares: `rows` say "this sum of unknowns is y,
// give or take sd". An odd one (a piece priced far above what it does, a reading of the wrong creature) is let go of by
// degrees, the further it stands from the rest. The answer comes with each unknown's own doubt, everything it leans on
// counted in.

export interface Row { of: [string, number][]; y: number; sd: number;
  /** y is the middle of a band this far each way, anywhere in it as likely: it holds the sum inside, and never pulls it to the middle. */
  half?: number;
  /** What it is, for tracing. */ tag?: string }
export interface Fit { at: Map<string, { x: number; sd: number; n: number }> }

/** Degrees of freedom of the let-go (Student's t): small lets odd rows go sooner. */
const NU = 4;
/** What a band says of a sum already inside it, against a plain reading as wide as the band. */
const INSIDE = 0.1;

/**
 * Solve. `lone(name)`: unknowns that never share a row with another lone one (foes): eliminated first, so the work
 * goes with the cube of the rest, not of them all. Every unknown needs a row of its own (a prior), however loose.
 */
export function solve(rows: Row[], lone: (name: string) => boolean = () => false, rounds = 8): Fit {
  const names = [...new Set(rows.flatMap(r => r.of.map(([k]) => k)))];
  const A = names.filter(k => !lone(k)), F = names.filter(lone);
  const ia = new Map(A.map((k, i) => [k, i])), jf = new Map(F.map((k, j) => [k, j]));
  const n = A.length, m = F.length;
  const x = new Float64Array(n), f = new Float64Array(m);
  const wt = rows.map(() => 1), y = rows.map(r => r.y);
  let cov: Float64Array[] = [], D = new Float64Array(m), B: Float64Array[] = [];
  const at = (k: string) => { const i = ia.get(k); return i !== undefined ? x[i] : f[jf.get(k)!]; };
  for (let round = 0; round < rounds; round++) {
    const M = Array.from({ length: n }, () => new Float64Array(n)), b = new Float64Array(n);
    D = new Float64Array(m); const d = new Float64Array(m); B = Array.from({ length: m }, () => new Float64Array(n));
    rows.forEach((r, q) => {
      const w = wt[q] / (r.sd * r.sd);
      for (const [k, c] of r.of) {
        const i = ia.get(k);
        if (i === undefined) { const j = jf.get(k)!; D[j] += w * c * c; d[j] += w * c * y[q]; for (const [k2, c2] of r.of) { const i2 = ia.get(k2); if (i2 !== undefined) B[j][i2] += w * c * c2; } }
        else { b[i] += w * c * y[q]; for (const [k2, c2] of r.of) { const i2 = ia.get(k2); if (i2 !== undefined) M[i][i2] += w * c * c2; } }
      }
    });
    for (let j = 0; j < m; j++) { const row = B[j], nz: number[] = []; row.forEach((v, i) => { if (v) nz.push(i); }); for (const i of nz) { b[i] -= row[i] * d[j] / D[j]; for (const i2 of nz) M[i][i2] -= row[i] * row[i2] / D[j]; } }
    cov = invert(M);
    for (let i = 0; i < n; i++) { let s = 0; for (let k = 0; k < n; k++) s += cov[i][k] * b[k]; x[i] = s; }
    for (let j = 0; j < m; j++) { let s = d[j]; for (let i = 0; i < n; i++) if (B[j][i]) s -= B[j][i] * x[i]; f[j] = s / D[j]; }
    rows.forEach((r, q) => {
      const v = r.of.reduce((s, [k, c]) => s + c * at(k), 0);
      if (r.half !== undefined) {
        // (inside its band: next to nothing said, where it stands is as good as anywhere; outside: held to the edge)
        if (Math.abs(v - r.y) <= r.half) { y[q] = v; wt[q] = INSIDE * (r.sd / r.half) ** 2; return; }
        y[q] = r.y + Math.sign(v - r.y) * r.half;
      }
      const e = (v - y[q]) / r.sd; wt[q] = (NU + 1) / (NU + e * e);
    });
  }
  const count = new Map<string, number>();
  for (const r of rows) if (r.tag !== 'prior') for (const [k] of r.of) count.set(k, (count.get(k) ?? 0) + 1);
  const out: Fit['at'] = new Map();
  A.forEach((k, i) => out.set(k, { x: x[i], sd: Math.sqrt(Math.max(0, cov[i][i])), n: count.get(k) ?? 0 }));
  F.forEach((k, j) => {
    let v = 1 / D[j]; const nz: number[] = []; B[j].forEach((b, i) => { if (b) nz.push(i); });
    for (const i of nz) for (const i2 of nz) v += B[j][i] * B[j][i2] * cov[i][i2] / (D[j] * D[j]);
    out.set(k, { x: f[j], sd: Math.sqrt(v), n: count.get(k) ?? 0 });
  });
  return { at: out };
}

/** The inverse of a symmetric positive matrix (Cholesky). */
function invert(M: Float64Array[]): Float64Array[] {
  const n = M.length, L = Array.from({ length: n }, () => new Float64Array(n));
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
    let s = M[i][j]; const a = L[i], b = L[j];
    for (let k = 0; k < j; k++) s -= a[k] * b[k];
    L[i][j] = i === j ? Math.sqrt(Math.max(s, 1e-12)) : s / L[j][j];
  }
  const I = Array.from({ length: n }, () => new Float64Array(n)); // L^-1
  for (let c = 0; c < n; c++) for (let i = c; i < n; i++) { let s = i === c ? 1 : 0; for (let k = c; k < i; k++) s -= L[i][k] * I[k][c]; I[i][c] = s / L[i][i]; }
  const out = Array.from({ length: n }, () => new Float64Array(n));
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) { let s = 0; for (let k = i; k < n; k++) s += I[k][i] * I[k][j]; out[i][j] = out[j][i] = s; }
  return out;
}

/**
 * What a comparison's step says of ln(greater / lesser), by the game's cut-offs (cmd/live/state.c, whole-number
 * arithmetic: 0.95, 0.6375, 0.325): the band's middle, and how far it runs each way. The last has no far edge: taken as wide again.
 */
export const STEP_LN: { mid: number; half: number }[] = (() => {
  const cut = [0, -Math.log(0.95), -Math.log(0.6375), -Math.log(0.325), -Math.log(0.12)];
  return [0, 1, 2, 3].map(i => i === 0 ? { mid: 0, half: cut[1] } : { mid: (cut[i] + cut[i + 1]) / 2, half: (cut[i + 1] - cut[i]) / 2 });
})();
