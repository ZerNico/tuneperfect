import { beatToMs, msToBeat } from "./bpm";
import type { Phrase } from "./phrase";
import type { LocalSong } from "./song";

const DEFAULT_TARGET_DURATION_MS = 30000; // 30 seconds
const MEDLEY_BUFFER_MS = 3000; // 3 seconds buffer before and after

export function getMedleySong(song: LocalSong, targetDurationMs: number = DEFAULT_TARGET_DURATION_MS) {
  const medleyBeats = getMedleyBeats(song, targetDurationMs);

  if (!medleyBeats) {
    // If no medley found, return original song
    return song;
  }

  const { startBeat, endBeat } = medleyBeats;

  // Filter phrases to only include those within the medley beat range
  const filteredVoices = song.voices.map((voice) => {
    const filteredPhrases = (voice.phrases ?? []).filter((phrase) => {
      // Include phrase if any of its notes fall within the medley range
      return phrase.notes.some((note) => {
        const noteStartBeat = note.startBeat;
        const noteEndBeat = note.startBeat + note.length;
        // Phrase is included if it overlaps with the medley range
        return noteStartBeat < endBeat && noteEndBeat > startBeat;
      });
    });

    return {
      ...voice,
      phrases: filteredPhrases,
    };
  });

  // Whole phrases are kept, so playback must cover all of their notes too (in every voice): a note that never
  // plays would still count towards the best possible score.
  const kept = filteredVoices.flatMap((voice) => voice.phrases.flatMap((phrase) => phrase.notes));
  const firstBeat = Math.min(startBeat, ...kept.map((note) => note.startBeat));
  const lastBeat = Math.max(endBeat, ...kept.map((note) => note.startBeat + note.length));

  return {
    ...song,
    start: beatToMs(song, firstBeat) - MEDLEY_BUFFER_MS,
    end: beatToMs(song, lastBeat) + MEDLEY_BUFFER_MS,
    voices: filteredVoices,
  };
}

/** The section the song's author marked for medleys: in beats, or (newer files) in ms of song time. */
function explicitMedleyBeats(song: LocalSong) {
  if (song.medleyStartBeat !== null && song.medleyEndBeat !== null) {
    return { startBeat: song.medleyStartBeat, endBeat: song.medleyEndBeat };
  }
  if (song.medleyStart !== null && song.medleyEnd !== null && song.medleyEnd > song.medleyStart) {
    return { startBeat: msToBeat(song, song.medleyStart), endBeat: msToBeat(song, song.medleyEnd) };
  }
  return null;
}

function getMedleyBeats(song: LocalSong, targetDurationMs: number) {
  // If the medley is marked in the file, use it
  const explicit = explicitMedleyBeats(song);
  if (explicit) {
    const explicitDuration = beatToMs(song, explicit.endBeat) - beatToMs(song, explicit.startBeat);

    // If the explicit window is already long enough, use it as-is
    if (explicitDuration >= targetDurationMs) return explicit;

    // Otherwise extend it to meet the target
    const phrases = getAllPhrases(song);
    return {
      startBeat: explicit.startBeat,
      endBeat: extendToMinimumDuration(song, phrases, explicit.startBeat, explicit.endBeat, targetDurationMs),
    };
  }

  const phrases = getAllPhrases(song);

  if (phrases.length === 0) {
    return null;
  }

  // Find all medley candidates by detecting repeated sections
  const medleyCandidates = findRepeatedSections(phrases);

  // If no medley candidates found, fallback to middle estimate
  if (medleyCandidates.length === 0) {
    return getFallbackMedleyBeats(song, phrases, targetDurationMs);
  }

  // Find the longest medley candidate (backwards to take first longest, not last longest)
  const longestCandidate = findLongestCandidate(medleyCandidates);
  if (!longestCandidate) {
    return getFallbackMedleyBeats(song, phrases, targetDurationMs);
  }

  const { start: medleyStartLine, end: medleyEndLine } = longestCandidate;
  const medleyLineCount = medleyEndLine - medleyStartLine + 1;

  // Need at least 3 lines for a valid medley
  if (medleyLineCount <= 3) {
    return getFallbackMedleyBeats(song, phrases, targetDurationMs);
  }

  // Calculate beat positions
  const startPhrase = phrases[medleyStartLine];
  const endPhrase = phrases[medleyEndLine];

  if (!startPhrase || !endPhrase) {
    return getFallbackMedleyBeats(song, phrases, targetDurationMs);
  }

  const firstNote = startPhrase.notes[0];
  const lastNote = endPhrase.notes[endPhrase.notes.length - 1];

  if (!firstNote || !lastNote) {
    return getFallbackMedleyBeats(song, phrases, targetDurationMs);
  }

  // From the first note of the start line to the end of the last note of the end line.
  const medleyStartBeat = firstNote.startBeat;
  let medleyEndBeat = lastNote.startBeat + lastNote.length;

  // Validate minimum duration - extend if needed
  const medleyStartMs = beatToMs(song, medleyStartBeat);
  const medleyEndMs = beatToMs(song, medleyEndBeat);
  const medleyDuration = medleyEndMs - medleyStartMs;

  if (medleyDuration < targetDurationMs) {
    medleyEndBeat = extendToMinimumDuration(song, phrases, medleyStartBeat, medleyEndBeat, targetDurationMs);
  }

  return {
    startBeat: medleyStartBeat,
    endBeat: medleyEndBeat,
  };
}

/**
 * Without a repeated chorus: from the phrase that starts nearest the middle of the song, for the target duration.
 * Anchored on a phrase so the window always has something to sing (the plain middle may be an instrumental).
 */
function getFallbackMedleyBeats(song: LocalSong, phrases: Phrase[], targetDurationMs: number) {
  const lastPhrase = phrases[phrases.length - 1];
  const lastNote = lastPhrase?.notes[lastPhrase.notes.length - 1];
  if (!lastNote) return null;

  const middleBeat = (lastNote.startBeat + lastNote.length) / 2;
  const start = phrases.reduce((best, phrase) =>
    Math.abs(phrase.notes[0]!.startBeat - middleBeat) < Math.abs(best.notes[0]!.startBeat - middleBeat) ? phrase : best,
  );
  const startBeat = start.notes[0]!.startBeat;
  const startPhraseEnd = start.notes.at(-1)!;
  // At least the target duration, also near the end of a song where no later phrase reaches that far.
  const bpm = (song.bpm ?? 0) * 4;
  const minEndBeat = startBeat + (targetDurationMs * bpm) / (1000 * 60);
  const endBeat = Math.max(
    minEndBeat,
    extendToMinimumDuration(
      song,
      phrases,
      startBeat,
      startPhraseEnd.startBeat + startPhraseEnd.length,
      targetDurationMs,
    ),
  );

  return { startBeat, endBeat };
}

/**
 * Finds all repeated sections in the phrases by comparing each phrase
 * with phrases at least 4 positions later
 */
function findRepeatedSections(phrases: Phrase[]) {
  const candidates: { start: number; end: number }[] = [];

  for (let i = 0; i <= phrases.length - 2; i++) {
    const firstPhrase = phrases[i];
    if (!firstPhrase) continue;

    const firstLine = normalizePhraseText(firstPhrase);

    for (let j = i + 4; j <= phrases.length - 1; j++) {
      const secondPhrase = phrases[j];
      if (!secondPhrase) continue;

      const secondLine = normalizePhraseText(secondPhrase);

      if (firstLine === secondLine) {
        // Found a match, extend forward to find the full repeated block
        const tempMedleyStart = i;
        let tempMedleyEnd = i;

        const max = j + (j - i) - 1 > phrases.length - 1 ? phrases.length - j - 1 : j - i - 1;

        for (let k = 1; k <= max; k++) {
          const firstPhraseExtended = phrases[i + k];
          const secondPhraseExtended = phrases[j + k];

          if (!firstPhraseExtended || !secondPhraseExtended) break;

          const firstLineExtended = normalizePhraseText(firstPhraseExtended);
          const secondLineExtended = normalizePhraseText(secondPhraseExtended);

          if (firstLineExtended === secondLineExtended) {
            tempMedleyEnd = i + k;
          } else {
            break;
          }
        }

        candidates.push({
          start: tempMedleyStart,
          end: tempMedleyEnd,
        });
      }
    }
  }

  return candidates;
}

/**
 * Finds the longest medley candidate (backwards to take first longest, not last longest)
 */
function findLongestCandidate(candidates: { start: number; end: number }[]) {
  if (candidates.length === 0) return null;

  let longestIndex = 0;
  for (let l = candidates.length - 1; l >= 0; l--) {
    const candidate = candidates[l];
    const longestCandidate = candidates[longestIndex];

    if (!candidate || !longestCandidate) continue;

    const candidateLength = candidate.end - candidate.start;
    const longestLength = longestCandidate.end - longestCandidate.start;

    if (candidateLength >= longestLength) {
      longestIndex = l;
    }
  }

  return candidates[longestIndex] ?? null;
}

/**
 * Extends the medley end beat to meet the minimum duration requirement
 */
function extendToMinimumDuration(
  song: LocalSong,
  phrases: Phrase[],
  medleyStartBeat: number,
  medleyEndBeat: number,
  targetDurationMs: number,
) {
  // Calculate approximate end beat needed for minimum duration
  const bpm = (song.bpm ?? 0) * 4; // Convert to actual BPM
  const medleyMinBeats = (targetDurationMs * bpm) / (1000 * 60);
  const approximateEndBeat = medleyStartBeat + medleyMinBeats - 1;

  // Find the line that contains approximateEndBeat, set medleyEndBeat to last beat of this line
  for (const phrase of phrases) {
    for (const note of phrase.notes) {
      if (note.startBeat > approximateEndBeat) {
        // Found the line, use the last note of this line
        const phraseLastNote = phrase.notes[phrase.notes.length - 1];
        if (phraseLastNote) {
          return phraseLastNote.startBeat + phraseLastNote.length;
        }
        break;
      }
    }
  }

  return medleyEndBeat;
}

/**
 * Normalizes phrase text by joining all note texts, converting to lowercase,
 * and removing punctuation (commas, periods, exclamation marks, question marks, tildes, spaces)
 */
function normalizePhraseText(phrase: Phrase) {
  if (!phrase.notes?.length) {
    return "";
  }

  return phrase.notes
    .map((note) => note.text)
    .join("")
    .toLowerCase()
    .replace(/[,.!?~ ]/g, "");
}

function getAllPhrases(song: LocalSong) {
  if (!song.voices?.length) return [];

  const phrases = song.voices.flatMap((voice) => voice.phrases ?? []).filter((phrase) => phrase.notes?.length > 0);

  // Sort by start beat
  phrases.sort((a, b) => {
    const aStart = a.notes[0]?.startBeat ?? 0;
    const bStart = b.notes[0]?.startBeat ?? 0;
    return aStart - bStart;
  });

  return phrases;
}
