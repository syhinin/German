import type { FluencyMetrics } from "../../shared/types";

/**
 * German syllable heuristic counting vowel/diphthong nuclei.
 * Handles common German diphthongs: ei, ie, eu, äu, au, ai, ey, ay.
 */
export function countGermanSyllables(text: string): number {
  const words = text
    .toLowerCase()
    .replace(/[^a-zäöüß\s-]/g, " ")
    .split(/[\s-]+/)
    .filter(Boolean);

  let total = 0;
  for (const word of words) {
    const matches = word.match(/[aeiouyäöü]+/g);
    if (matches && matches.length > 0) {
      total += matches.length;
    } else if (word.length > 0) {
      total += 1;
    }
  }
  return total;
}

export function countWords(text: string): number {
  return text
    .trim()
    .split(/\s+/)
    .filter((w) => /[a-zA-ZäöüÄÖÜß0-9]/.test(w)).length;
}

/**
 * Pure acoustic VAD pause analyzer (runs completely on the client).
 * Uses 20 ms RMS frames and flags contiguous silences >= 250 ms inside speech bounds.
 */
export function analyzePcmSamples(
  samples: Float32Array,
  sampleRate: number,
  transcript: string
): FluencyMetrics {
  const wordCount = countWords(transcript);
  const syllableCount = countGermanSyllables(transcript);
  const durationMs =
    sampleRate > 0 ? Math.round((samples.length / sampleRate) * 1000) : 0;

  if (samples.length === 0 || sampleRate <= 0 || durationMs < 200) {
    return {
      durationMs,
      speakingMs: durationMs,
      wordCount,
      syllableCount,
      speechRateSpm: 0,
      articulationRateSpm: 0,
      meanLengthRun: wordCount,
      pauseCount: 0,
      avgPauseMs: 0,
      midClausePauseRatio: 0,
    };
  }

  const frameSize = Math.max(1, Math.floor(sampleRate * 0.02)); // 20 ms frame
  const frameMs = (frameSize / sampleRate) * 1000;
  const frameCount = Math.floor(samples.length / frameSize);

  const rmsValues: number[] = new Array(frameCount);
  for (let i = 0; i < frameCount; i++) {
    let sumSq = 0;
    const offset = i * frameSize;
    for (let j = 0; j < frameSize; j++) {
      const s = samples[offset + j];
      sumSq += s * s;
    }
    rmsValues[i] = Math.sqrt(sumSq / frameSize);
  }

  // Adaptive threshold based on 15th percentile noise floor
  const sorted = [...rmsValues].sort((a, b) => a - b);
  const noiseFloor = sorted[Math.floor(sorted.length * 0.15)] ?? 0;
  const peak = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
  const threshold = Math.max(0.012, noiseFloor * 2.6, peak * 0.08);

  const isSpeech = rmsValues.map((r) => r >= threshold);
  const firstSpeechIdx = isSpeech.indexOf(true);
  const lastSpeechIdx = isSpeech.lastIndexOf(true);

  if (firstSpeechIdx === -1 || lastSpeechIdx <= firstSpeechIdx) {
    return {
      durationMs,
      speakingMs: 0,
      wordCount,
      syllableCount,
      speechRateSpm: 0,
      articulationRateSpm: 0,
      meanLengthRun: wordCount,
      pauseCount: 0,
      avgPauseMs: 0,
      midClausePauseRatio: 0,
    };
  }

  const minPauseFrames = Math.ceil(250 / frameMs);
  const pauseLengthsMs: number[] = [];
  let silentRunFrames = 0;
  let speakingFrames = 0;

  for (let i = firstSpeechIdx; i <= lastSpeechIdx; i++) {
    if (isSpeech[i]) {
      if (silentRunFrames >= minPauseFrames) {
        pauseLengthsMs.push(silentRunFrames * frameMs);
      }
      silentRunFrames = 0;
      speakingFrames++;
    } else {
      silentRunFrames++;
    }
  }

  const spanMs = (lastSpeechIdx - firstSpeechIdx + 1) * frameMs;
  const speakingMs = Math.max(frameMs, speakingFrames * frameMs);
  const pauseCount = pauseLengthsMs.length;
  const totalPauseMs = pauseLengthsMs.reduce((acc, p) => acc + p, 0);
  const avgPauseMs = pauseCount > 0 ? Math.round(totalPauseMs / pauseCount) : 0;

  const speechRateSpm =
    spanMs > 0 ? Number(((syllableCount / spanMs) * 60000).toFixed(1)) : 0;
  const articulationRateSpm =
    speakingMs > 0 ? Number(((syllableCount / speakingMs) * 60000).toFixed(1)) : 0;

  const runs = Math.max(1, pauseCount + 1);
  const meanLengthRun = Number((wordCount / runs).toFixed(2));

  // Approximate clause-boundary pauses from punctuation count in transcript
  const clauseBoundaries = (transcript.match(/[.!?;:,]/g) ?? []).length;
  const midClausePauses = Math.max(0, pauseCount - clauseBoundaries);
  const midClausePauseRatio =
    pauseCount > 0 ? Number((midClausePauses / pauseCount).toFixed(2)) : 0;

  return {
    durationMs: Math.round(spanMs),
    speakingMs: Math.round(speakingMs),
    wordCount,
    syllableCount,
    speechRateSpm,
    articulationRateSpm,
    meanLengthRun,
    pauseCount,
    avgPauseMs,
    midClausePauseRatio,
  };
}

export async function analyzeAudioBlob(
  blob: Blob,
  transcript: string
): Promise<FluencyMetrics> {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    const ctx = new AudioCtx();
    try {
      const ab = await blob.arrayBuffer();
      const decoded = await ctx.decodeAudioData(ab.slice(0));
      const channel = decoded.getChannelData(0);
      return analyzePcmSamples(channel, decoded.sampleRate, transcript);
    } finally {
      await ctx.close();
    }
  } catch {
    // Graceful fallback if AudioContext fails in restricted WebView
    const wordCount = countWords(transcript);
    const syllableCount = countGermanSyllables(transcript);
    return {
      durationMs: 0,
      speakingMs: 0,
      wordCount,
      syllableCount,
      speechRateSpm: 0,
      articulationRateSpm: 0,
      meanLengthRun: wordCount,
      pauseCount: 0,
      avgPauseMs: 0,
      midClausePauseRatio: 0,
    };
  }
}
