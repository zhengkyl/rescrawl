// feTurbulence's fractal noise, from the reference
// code in the SVG spec, which browsers follow, so
// exports can match the canvas's filters

const SIZE = 0x100;
const MASK = 0xff;
const PERLIN = 0x1000;
// the spec's random numbers
const M = 2147483647;
const A = 16807;
const Q = 127773;
const R = 2836;

const curve = (t: number) => t * t * (3 - 2 * t);

// the noise of a channel, 0 to 3 for R, G, B, A, at
// a point in user units times the base frequency,
// from 0 to 1
export function fractalNoise(seed: number, octaves: number) {
  let s = seed <= 0 ? -(seed % (M - 1)) + 1 : Math.min(seed, M - 1);
  const random = () => {
    s = A * (s % Q) - R * Math.floor(s / Q);
    if (s <= 0) s += M;
    return s;
  };
  const lattice = new Int32Array(SIZE + SIZE + 2);
  // x, y of each lattice point's gradient, by channel
  const gradients = [0, 1, 2, 3].map(() => new Float64Array(2 * (SIZE + SIZE + 2)));
  for (const g of gradients) {
    for (let i = 0; i < SIZE; i++) {
      lattice[i] = i;
      const x = ((random() % (SIZE + SIZE)) - SIZE) / SIZE;
      const y = ((random() % (SIZE + SIZE)) - SIZE) / SIZE;
      const length = Math.hypot(x, y);
      g[2 * i] = x / length;
      g[2 * i + 1] = y / length;
    }
  }
  for (let i = SIZE - 1; i > 0; i--) {
    const k = lattice[i];
    const j = random() % SIZE;
    lattice[i] = lattice[j];
    lattice[j] = k;
  }
  for (let i = 0; i < SIZE + 2; i++) {
    lattice[SIZE + i] = lattice[i];
    for (const g of gradients) {
      g[2 * (SIZE + i)] = g[2 * i];
      g[2 * (SIZE + i) + 1] = g[2 * i + 1];
    }
  }

  function noise(g: Float64Array, x: number, y: number) {
    const tx = x + PERLIN;
    const ty = y + PERLIN;
    const bx0 = Math.floor(tx) & MASK;
    const by0 = Math.floor(ty) & MASK;
    const bx1 = (bx0 + 1) & MASK;
    const by1 = (by0 + 1) & MASK;
    const rx0 = tx - Math.floor(tx);
    const ry0 = ty - Math.floor(ty);
    const rx1 = rx0 - 1;
    const ry1 = ry0 - 1;
    const i = lattice[bx0];
    const j = lattice[bx1];
    const b00 = 2 * lattice[i + by0];
    const b10 = 2 * lattice[j + by0];
    const b01 = 2 * lattice[i + by1];
    const b11 = 2 * lattice[j + by1];
    const sx = curve(rx0);
    const sy = curve(ry0);
    let u = rx0 * g[b00] + ry0 * g[b00 + 1];
    let v = rx1 * g[b10] + ry0 * g[b10 + 1];
    const a = u + sx * (v - u);
    u = rx0 * g[b01] + ry1 * g[b01 + 1];
    v = rx1 * g[b11] + ry1 * g[b11 + 1];
    const b = u + sx * (v - u);
    return a + sy * (b - a);
  }

  return (channel: number, x: number, y: number) => {
    const g = gradients[channel];
    let sum = 0;
    let ratio = 1;
    for (let o = 0; o < octaves; o++) {
      sum += noise(g, x, y) / ratio;
      x *= 2;
      y *= 2;
      ratio *= 2;
    }
    return Math.min(1, Math.max(0, (sum + 1) / 2));
  };
}
