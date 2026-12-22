/**
 * Isolation Forest (Liu, Ting & Zhou, 2008) in plain JavaScript.
 *
 * Points that random axis-parallel splits isolate quickly are anomalies.
 * A small seeded PRNG keeps the scores reproducible across runs.
 */

const averagePathLength = (n) => {
  if (n <= 1) return 0;
  if (n === 2) return 1;
  return 2 * (Math.log(n - 1) + 0.5772156649) - (2 * (n - 1)) / n;
};

const seededRandom = (seed) => {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
};

class IsolationTree {
  constructor(indices, data, depth, maxDepth, random) {
    this.left = null;
    this.right = null;
    this.splitFeature = -1;
    this.splitValue = 0;
    this.size = indices.length;

    if (depth >= maxDepth || indices.length <= 1) {
      this.isLeaf = true;
      return;
    }

    const numFeatures = data[0].length;
    const ranges = [];
    for (let f = 0; f < numFeatures; f += 1) {
      let min = Infinity;
      let max = -Infinity;
      for (const i of indices) {
        const value = data[i][f];
        if (value < min) min = value;
        if (value > max) max = value;
      }
      if (max > min) ranges.push({ f, min, max });
    }
    if (!ranges.length) {
      this.isLeaf = true;
      return;
    }

    const pick = ranges[Math.floor(random() * ranges.length)];
    this.splitFeature = pick.f;
    this.splitValue = pick.min + random() * (pick.max - pick.min);

    const left = [];
    const right = [];
    for (const i of indices) {
      if (data[i][pick.f] < this.splitValue) left.push(i);
      else right.push(i);
    }
    if (!left.length || !right.length) {
      this.isLeaf = true;
      return;
    }

    this.isLeaf = false;
    this.left = new IsolationTree(left, data, depth + 1, maxDepth, random);
    this.right = new IsolationTree(right, data, depth + 1, maxDepth, random);
  }

  pathLength(point, depth = 0) {
    if (this.isLeaf) return depth + averagePathLength(this.size);
    const branch = point[this.splitFeature] < this.splitValue ? this.left : this.right;
    return branch.pathLength(point, depth + 1);
  }
}

/**
 * Anomaly score per row, in 0..1 (higher = more anomalous, 0.5 = average).
 * Rows are numeric feature vectors.
 */
const isolationForestScores = (data, { trees = 100, sampleSize = 256, seed = 42 } = {}) => {
  const n = data.length;
  if (n < 3) return data.map(() => 0);

  const random = seededRandom(seed);
  const sub = Math.min(sampleSize, n);
  const maxDepth = Math.ceil(Math.log2(Math.max(sub, 2)));
  const forest = [];
  for (let t = 0; t < trees; t += 1) {
    const indices = [];
    for (let i = 0; i < sub; i += 1) {
      indices.push(Math.floor(random() * n));
    }
    forest.push(new IsolationTree(indices, data, 0, maxDepth, random));
  }

  const c = averagePathLength(sub);
  return data.map((point) => {
    const avgPath =
      forest.reduce((sum, tree) => sum + tree.pathLength(point), 0) / forest.length;
    return Math.pow(2, -avgPath / (c || 1));
  });
};

module.exports = { isolationForestScores };
