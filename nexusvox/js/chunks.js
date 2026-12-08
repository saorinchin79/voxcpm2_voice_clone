// Long recordings are cut into pieces Whisper can read (it sees 30 s at a time).
// Each cut lands on the quietest moment near the limit, so words stay whole.

/**
 * Returns [{start, end, silent, voiceStart, voiceEnd}] in samples. A piece
 * with no frame louder than `silenceRms` is marked silent: Whisper invents
 * text for silence, so those pieces are skipped. voiceStart/voiceEnd bound
 * the part of the piece that holds sound, padded by `padSec`, so text timed
 * from a piece starts when the speaking does rather than at the cut.
 */
export function planChunks(samples, rate, { maxSec = 28, minSec = 12, frameSec = 0.02, silenceRms = 0.004, padSec = 0.1 } = {}) {
  const frame = Math.max(1, Math.round(frameSec * rate));
  const nFrames = Math.ceil(samples.length / frame);
  if (!nFrames) return [];
  const energy = new Float32Array(nFrames);
  for (let f = 0; f < nFrames; f++) {
    const from = f * frame;
    const to = Math.min(samples.length, from + frame);
    let acc = 0;
    for (let i = from; i < to; i++) acc += samples[i] * samples[i];
    energy[f] = Math.sqrt(acc / Math.max(1, to - from));
  }
  // Average over about 200 ms, so a quiet instant inside a word never wins.
  const win = 5;
  const smooth = new Float32Array(nFrames);
  for (let f = 0; f < nFrames; f++) {
    let acc = 0;
    let n = 0;
    for (let k = Math.max(0, f - win); k <= Math.min(nFrames - 1, f + win); k++) { acc += energy[k]; n++; }
    smooth[f] = acc / n;
  }
  const maxF = Math.floor(maxSec / frameSec);
  const minF = Math.floor(minSec / frameSec);
  const bounds = [];
  let start = 0;
  while (start < nFrames) {
    if (nFrames - start <= maxF) { bounds.push([start, nFrames]); break; }
    let best = start + maxF;
    let bestE = Number.POSITIVE_INFINITY;
    for (let f = start + minF; f <= start + maxF; f++) {
      if (smooth[f] <= bestE) { bestE = smooth[f]; best = f; }
    }
    bounds.push([start, best]);
    start = best;
  }
  const pad = Math.round(padSec / frameSec);
  return bounds.map(([a, b]) => {
    let peak = 0;
    for (let f = a; f < b; f++) if (energy[f] > peak) peak = energy[f];
    const from = a * frame;
    const to = Math.min(samples.length, b * frame);
    // Relative to the piece's loudest frame, so room noise in a quiet
    // recording does not count as speech.
    const floor = Math.max(silenceRms, peak * 0.1);
    let first = a;
    let last = b - 1;
    while (first < last && energy[first] < floor) first++;
    while (last > first && energy[last] < floor) last--;
    return {
      start: from, end: to, silent: peak < silenceRms,
      voiceStart: Math.max(from, (first - pad) * frame),
      voiceEnd: Math.min(to, (last + 1 + pad) * frame),
    };
  });
}
