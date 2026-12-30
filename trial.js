// Blind test: do the sleep tones help this person? 24 rated sessions, 12 with the beat and 12 with the same
// tone in both ears (no beat), in random order. The answer is worked out once, at the end, never along the way.
(function (root) {
  const PER_ARM = 12;
  const count = (rated, beat) => rated.filter(r => r.beat === beat).length;
  function nextArm(rated, random = Math.random) {
    const a = PER_ARM - count(rated, true), b = PER_ARM - count(rated, false);
    return random() * (a + b) < a;
  }
  // Exact permutation test on the difference in mean rating.
  function result(rated) {
    if (count(rated, true) < PER_ARM || count(rated, false) < PER_ARM) return null;
    const x = rated.map(r => r.score), n = x.length, k = count(rated, true), sum = x.reduce((p, q) => p + q, 0);
    const diffOf = s => s / k - (sum - s) / (n - k);
    const diff = diffOf(rated.filter(r => r.beat).reduce((p, r) => p + r.score, 0));
    // ways[j][s] = number of ways to pick j ratings that add up to s
    const ways = Array.from({ length: k + 1 }, () => new Array(sum + 1).fill(0)); ways[0][0] = 1;
    for (const v of x) for (let j = k; j > 0; j--) for (let s = sum; s >= v; s--) ways[j][s] += ways[j - 1][s - v];
    let all = 0, extreme = 0;
    ways[k].forEach((w, s) => { all += w; if (Math.abs(diffOf(s)) >= Math.abs(diff) - 1e-9) extreme += w; });
    const p = extreme / all;
    return { diff, p, verdict: p < 0.05 ? (diff > 0 ? 'helps' : 'hurts') : 'unclear' };
  }
  root.TideTrial = { PER_ARM, nextArm, result };
  if (typeof module !== 'undefined') module.exports = root.TideTrial;
})(typeof self !== 'undefined' ? self : globalThis);
