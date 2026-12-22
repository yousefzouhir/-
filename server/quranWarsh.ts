import fs from 'fs';
import path from 'path';
import type { AlignmentToken, QuranVerse, RecitationPosition } from '../src/types';

interface RawQuranFile {
  quran: QuranVerse[];
}

interface RawVerseMeta {
  verse: number;
  line: number;
  juz: number;
  manzil: number;
  page: number;
  ruku: number;
  maqra: number;
  sajda: boolean | { id: number; recommended: boolean; obligatory: boolean };
}

interface RawChapterMeta {
  chapter: number;
  name: string;
  englishname: string;
  arabicname: string;
  revelation: string;
  verses: RawVerseMeta[];
}

interface RawInfoFile {
  chapters: RawChapterMeta[];
}

interface IndexedVerse {
  globalIndex: number;
  chapter: number;
  verse: number;
  text: string;
  normWords: string[];
  rawWords: string[];
  normText: string;
}

const QURAN_DATA_PATH = path.resolve(process.cwd(), 'server/data/quran-warsh.json');
const QURAN_INFO_PATH = path.resolve(process.cwd(), 'server/data/quran-info.json');

const UTHMANI_VARIANTS: Record<string, string> = {
  الصلوه: 'الصلاه',
  الزكوه: 'الزكاه',
  الحيوه: 'الحياه',
  الغدوه: 'الغداه',
  مشكوه: 'مشكاه',
  الربوا: 'الربا',
  سموت: 'سماوات',
  السموت: 'السماوات',
  علمين: 'عالمين',
  العلمين: 'العالمين',
  ابرهيم: 'ابراهيم',
  اسمعيل: 'اسماعيل',
  اسحق: 'اسحاق',
  هذ: 'هذا',
  ذالك: 'ذلك',
  اولئك: 'اوليك',
  الئك: 'اوليك',
  الرحمن: 'الرحمن',
  يومنون: 'يؤمنون',
  ومومن: 'ومؤمن',
  مومنون: 'مؤمنون',
  مومنين: 'مؤمنين',
  مومنه: 'مؤمنه',
  المومنون: 'المؤمنون',
  المومنين: 'المؤمنين',
  تومنون: 'تؤمنون',
  يومنه: 'يؤمنه',
  مالك: 'ملك',
};

/**
 * Normalizes Arabic Quranic text (both Uthmani Warsh and modern STT outputs)
 * strictly for indexing and position lookup. The original authentic Warsh
 * text is NEVER modified for display.
 */
export function normalizeArabicWord(word: string): string {
  if (!word) return '';
  let w = word
    // Remove Quranic stop signs, Warsh marks (U+06EC, U+06EA, U+08F1), diacritics, tatweel
    .replace(/[\u0610-\u061A\u0640\u064B-\u065F\u0670\u06D6-\u06ED\u08D3-\u08FF\uFEFF]/g, '')
    // Remove punctuation
    .replace(/[^\u0621-\u064A]/g, '')
    // Normalize Alef variants
    .replace(/[أإآٱٲٳٵ]/g, 'ا')
    // Normalize yaa / alef maqsura / hamza-on-yaa
    .replace(/[ىئ]/g, 'ي')
    // Normalize hamza-on-waw
    .replace(/ؤ/g, 'و')
    // Normalize taa marbuta
    .replace(/ة/g, 'ه');

  // Remove standalone hamza after vowelization differences (e.g., كفوا <-> كفؤا, شئ <-> شي)
  w = w.replace(/ء/g, '');

  // Apply Warsh / Uthmani spelling harmonization strictly for lookup
  if (UTHMANI_VARIANTS[w]) {
    w = UTHMANI_VARIANTS[w];
  }
  // Remove leading dagger-less differences for common words like "والاخرة" / "الاخرة"
  if (w === 'يؤمنون') w = 'يومنون';
  if (w === 'ومؤمن') w = 'ومومن';
  if (w === 'مؤمنون') w = 'مومنون';
  if (w === 'مؤمنين') w = 'مومنين';
  if (w === 'مؤمنه') w = 'مومنه';
  if (w === 'المؤمنون') w = 'المومنون';
  if (w === 'المؤمنين') w = 'المومنين';
  if (w === 'تؤمنون') w = 'تومنون';
  if (w === 'ملك' || w === 'مالك') w = 'ملك';

  // Common Quranic alef spelling variance
  w = w.replace(/^يايها/, 'ياايها').replace(/^هاولا/, 'هولا').replace(/^هؤلاء/, 'هولا');

  return w;
}

export function tokenizeNormalized(text: string): string[] {
  return text
    .split(/\s+/)
    .map(normalizeArabicWord)
    .filter((w) => w.length > 0);
}

/**
 * Splits a Warsh verse into display words while stripping trailing stop ornaments only from keys.
 */
function splitRawWords(text: string): string[] {
  return text
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length > 0);
}

function similarityScore(a: string, b: string): number {
  if (a === b) return 1;
  if (!a || !b) return 0;
  // Exact containment handles Warsh naql prefixes / attached waw-fa
  if (a.length >= 3 && b.length >= 3 && (a.includes(b) || b.includes(a))) {
    return Math.min(a.length, b.length) / Math.max(a.length, b.length);
  }
  const lenA = a.length;
  const lenB = b.length;
  if (Math.abs(lenA - lenB) > 2) return 0;

  // Lightweight Levenshtein
  const dp: number[] = Array.from({ length: lenB + 1 }, (_, i) => i);
  for (let i = 1; i <= lenA; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= lenB; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  const dist = dp[lenB];
  return 1 - dist / Math.max(lenA, lenB);
}

/**
 * Strips leading Isti'adha and Basmala ONLY when additional recitation words follow,
 * so starting any Surah with Basmala doesn't misidentify it as Al-Fatiha.
 */
function stripOpeningFormula(words: string[]): { words: string[]; strippedCount: number } {
  let idx = 0;
  const joined = words.slice(0, 12).join(' ');

  // Isti'adha: اعوذ بالله من الشيطان الرجيم
  if (
    words.length > 5 &&
    words[0].includes('اعوذ') &&
    words[1].includes('بالله') &&
    joined.includes('الشيطان')
  ) {
    const rajimIdx = words.findIndex((w, i) => i < 8 && w.includes('الرجيم'));
    if (rajimIdx >= 0 && words.length > rajimIdx + 2) {
      idx = rajimIdx + 1;
    }
  }

  // Basmala: بسم الله الرحمن الرحيم
  if (
    words.length - idx > 4 &&
    words[idx] === 'بسم' &&
    words[idx + 1] === 'الله' &&
    (words[idx + 2] || '').includes('الرحمن') &&
    (words[idx + 3] || '').includes('الرحيم')
  ) {
    // Only strip Basmala if there are words after it (otherwise reader may be reciting Al-Fatiha)
    const remaining = words.slice(idx + 4);
    const isFatiha =
      remaining.length >= 2 &&
      remaining[0].includes('الحمد') &&
      remaining[1].includes('لله');
    if (!isFatiha && remaining.length >= 2) {
      idx += 4;
    }
  }

  return { words: words.slice(idx), strippedCount: idx };
}

class WarshQuranCorpus {
  private verses: IndexedVerse[] = [];
  private chapters = new Map<number, RawChapterMeta>();
  private verseMetaMap = new Map<string, RawVerseMeta>();
  private bigramIndex = new Map<string, number[]>();
  private trigramIndex = new Map<string, number[]>();
  private wordIndex = new Map<string, number[]>();
  private loaded = false;

  public load(): void {
    if (this.loaded) return;

    const rawQuran = JSON.parse(fs.readFileSync(QURAN_DATA_PATH, 'utf8')) as RawQuranFile;
    const rawInfo = JSON.parse(fs.readFileSync(QURAN_INFO_PATH, 'utf8')) as RawInfoFile;

    for (const ch of rawInfo.chapters) {
      this.chapters.set(ch.chapter, ch);
      for (const v of ch.verses) {
        this.verseMetaMap.set(`${ch.chapter}:${v.verse}`, v);
      }
    }

    this.verses = rawQuran.quran.map((v, idx) => {
      const rawWords = splitRawWords(v.text);
      const normWords = rawWords.map(normalizeArabicWord).filter((w) => w.length > 0);
      return {
        globalIndex: idx,
        chapter: v.chapter,
        verse: v.verse,
        text: v.text,
        rawWords,
        normWords,
        normText: normWords.join(' '),
      };
    });

    // Build inverted indexes for fast cross-Quran localization
    for (let i = 0; i < this.verses.length; i++) {
      const v = this.verses[i];
      const nextV = this.verses[i + 1];
      const combinedWords =
        nextV && nextV.chapter === v.chapter
          ? [...v.normWords, ...nextV.normWords.slice(0, 3)]
          : v.normWords;

      const seenWords = new Set<string>();
      for (const w of v.normWords) {
        if (w.length >= 2 && !seenWords.has(w)) {
          seenWords.add(w);
          const list = this.wordIndex.get(w);
          if (list) list.push(i);
          else this.wordIndex.set(w, [i]);
        }
      }

      const seenBi = new Set<string>();
      for (let j = 0; j < combinedWords.length - 1; j++) {
        const bg = `${combinedWords[j]} ${combinedWords[j + 1]}`;
        if (!seenBi.has(bg)) {
          seenBi.add(bg);
          const list = this.bigramIndex.get(bg);
          if (list) list.push(i);
          else this.bigramIndex.set(bg, [i]);
        }
      }

      const seenTri = new Set<string>();
      for (let j = 0; j < combinedWords.length - 2; j++) {
        const tg = `${combinedWords[j]} ${combinedWords[j + 1]} ${combinedWords[j + 2]}`;
        if (!seenTri.has(tg)) {
          seenTri.add(tg);
          const list = this.trigramIndex.get(tg);
          if (list) list.push(i);
          else this.trigramIndex.set(tg, [i]);
        }
      }
    }

    this.loaded = true;
  }

  public getCorpusStats() {
    this.load();
    return {
      totalChapters: this.chapters.size,
      totalVerses: this.verses.length,
      source: 'رواية ورش عن نافع — نص معتمد (مجمع الملك فهد لطباعة المصحف الشريف)',
    };
  }

  public getChapterName(chapter: number): string {
    this.load();
    return this.chapters.get(chapter)?.arabicname?.replace(/\s+/g, ' ').trim() || `سورة ${chapter}`;
  }

  public getVerse(chapter: number, verse: number): QuranVerse | null {
    this.load();
    const found = this.verses.find((v) => v.chapter === chapter && v.verse === verse);
    return found ? { chapter: found.chapter, verse: found.verse, text: found.text } : null;
  }

  public getVerseWindow(chapter: number, startVerse: number, endVerse: number): QuranVerse[] {
    this.load();
    return this.verses
      .filter((v) => v.chapter === chapter && v.verse >= startVerse && v.verse <= endVerse)
      .map((v) => ({ chapter: v.chapter, verse: v.verse, text: v.text }));
  }

  /**
   * Automatically locates ANY recitation position across all 114 surahs and 6,236 verses
   * — even when starting mid-Surah, mid-Ayah, at the start of a page, or at a Thumn/Hizb.
   */
  public locateRecitationPosition(
    rawTranscript: string,
    hint?: { chapter?: number; startVerse?: number }
  ): RecitationPosition | null {
    this.load();
    const allTokens = tokenizeNormalized(rawTranscript);
    if (allTokens.length === 0) return null;

    const { words: queryTokens } = stripOpeningFormula(allTokens);
    if (queryTokens.length === 0) return null;

    // Candidate scoring via trigrams (highest weight), bigrams, and rare words
    const scores = new Map<number, number>();
    const addScore = (idx: number, weight: number) => {
      scores.set(idx, (scores.get(idx) || 0) + weight);
    };

    for (let j = 0; j < queryTokens.length - 2; j++) {
      const tg = `${queryTokens[j]} ${queryTokens[j + 1]} ${queryTokens[j + 2]}`;
      const hits = this.trigramIndex.get(tg);
      if (hits && hits.length <= 60) {
        const w = 10 / Math.log2(hits.length + 2);
        for (const idx of hits) addScore(idx, w);
      }
    }

    for (let j = 0; j < queryTokens.length - 1; j++) {
      const bg = `${queryTokens[j]} ${queryTokens[j + 1]}`;
      const hits = this.bigramIndex.get(bg);
      if (hits && hits.length <= 80) {
        const w = 4 / Math.log2(hits.length + 2);
        for (const idx of hits) addScore(idx, w);
      }
    }

    // Rare single-word fallback (crucial when reader starts with 1-2 words or has slight STT variance)
    if (scores.size === 0 || queryTokens.length <= 3) {
      for (const word of queryTokens) {
        if (word.length < 3) continue;
        const hits = this.wordIndex.get(word);
        if (hits && hits.length <= 45) {
          const w = 2.5 / Math.log2(hits.length + 2);
          for (const idx of hits) addScore(idx, w);
        }
      }
    }

    // Slight continuity boost if Live mode already has a locked position
    if (hint?.chapter && hint?.startVerse) {
      const hintIdx = this.verses.findIndex(
        (v) => v.chapter === hint.chapter && v.verse === hint.startVerse
      );
      if (hintIdx >= 0) {
        for (let offset = -1; offset <= 5; offset++) {
          const idx = hintIdx + offset;
          if (idx >= 0 && idx < this.verses.length && this.verses[idx].chapter === hint.chapter) {
            addScore(idx, 3.2);
          }
        }
      }
    }

    if (scores.size === 0) return null;

    // Evaluate top candidates with ordered multi-verse window alignment
    const topCandidates = [...scores.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 18)
      .map(([idx]) => idx);

    let best: {
      startIdx: number;
      endIdx: number;
      startWordIndex: number;
      ratio: number;
      matchedCount: number;
    } | null = null;

    for (const startIdx of topCandidates) {
      const startVerse = this.verses[startIdx];
      // Build window of verses covering up to queryTokens.length + 12 words in the same chapter
      const windowWords: { word: string; verseIdx: number; wordInVerse: number }[] = [];
      let endIdx = startIdx;
      const targetLen = Math.max(queryTokens.length + 14, 24);

      while (
        endIdx < this.verses.length &&
        this.verses[endIdx].chapter === startVerse.chapter &&
        windowWords.length < targetLen
      ) {
        const v = this.verses[endIdx];
        v.normWords.forEach((w, wi) => {
          windowWords.push({ word: w, verseIdx: endIdx, wordInVerse: wi });
        });
        if (windowWords.length >= queryTokens.length + 8 && endIdx >= startIdx) break;
        endIdx++;
      }

      // Find best alignment offset inside the start verse (handles mid-Ayah starts!)
      const maxOffset = Math.min(startVerse.normWords.length, windowWords.length);
      for (let offset = 0; offset < maxOffset; offset++) {
        // Greedy monotonic fuzzy matching allowing skips/insertions up to 2 tokens
        let qi = 0;
        let wi = offset;
        let scoreSum = 0;
        let matched = 0;
        let lastMatchedVerseIdx = startIdx;

        while (qi < queryTokens.length && wi < windowWords.length) {
          const qWord = queryTokens[qi];
          const s0 = similarityScore(qWord, windowWords[wi].word);
          if (s0 >= 0.72) {
            scoreSum += s0;
            matched++;
            lastMatchedVerseIdx = windowWords[wi].verseIdx;
            qi++;
            wi++;
            continue;
          }
          // Try 1-2 word omission in recitation
          if (wi + 1 < windowWords.length && similarityScore(qWord, windowWords[wi + 1].word) >= 0.78) {
            scoreSum += 0.85;
            matched++;
            lastMatchedVerseIdx = windowWords[wi + 1].verseIdx;
            qi++;
            wi += 2;
            continue;
          }
          if (wi + 2 < windowWords.length && similarityScore(qWord, windowWords[wi + 2].word) >= 0.82) {
            scoreSum += 0.8;
            matched++;
            lastMatchedVerseIdx = windowWords[wi + 2].verseIdx;
            qi++;
            wi += 3;
            continue;
          }
          // Try 1 extra word inserted in recitation
          if (qi + 1 < queryTokens.length && similarityScore(queryTokens[qi + 1], windowWords[wi].word) >= 0.78) {
            scoreSum += 0.8;
            matched++;
            lastMatchedVerseIdx = windowWords[wi].verseIdx;
            qi += 2;
            wi++;
            continue;
          }
          qi++;
          wi++;
        }

        const ratio = scoreSum / Math.max(queryTokens.length, 1);
        const startBonus = offset === 0 ? 0.03 : 0; // slight preference for ayah boundary on exact tie
        const effectiveRatio = ratio + startBonus;

        if (
          !best ||
          effectiveRatio > best.ratio + 0.005 ||
          (Math.abs(effectiveRatio - best.ratio) <= 0.005 && matched > best.matchedCount)
        ) {
          best = {
            startIdx,
            endIdx: lastMatchedVerseIdx,
            startWordIndex: offset,
            ratio: Math.min(1, ratio),
            matchedCount: matched,
          };
        }
      }
    }

    if (!best || best.matchedCount < Math.min(2, queryTokens.length) || best.ratio < 0.34) {
      return null;
    }

    const startObj = this.verses[best.startIdx];
    const endObj = this.verses[best.endIdx];
    const chapterMeta = this.chapters.get(startObj.chapter);
    const verseMeta = this.verseMetaMap.get(`${startObj.chapter}:${startObj.verse}`);

    const maqra = verseMeta?.maqra || 1;
    const hizb = Math.ceil(maqra / 4);
    const quarterInHizb = ((maqra - 1) % 4) + 1;
    const quarterNames = ['بداية الحزب', 'ربع الحزب', 'نصف الحزب', 'ثلاثة أرباع الحزب'];
    const thumnLabel = `الحزب ${hizb} · ${quarterNames[quarterInHizb - 1] || 'ربع الحزب'}`;

    const matchedVerses: QuranVerse[] = [];
    for (let i = best.startIdx; i <= best.endIdx; i++) {
      const v = this.verses[i];
      if (v.chapter === startObj.chapter) {
        matchedVerses.push({ chapter: v.chapter, verse: v.verse, text: v.text });
      }
    }

    const contextBefore: QuranVerse[] = [];
    for (let i = Math.max(0, best.startIdx - 1); i < best.startIdx; i++) {
      if (this.verses[i].chapter === startObj.chapter) {
        contextBefore.push({
          chapter: this.verses[i].chapter,
          verse: this.verses[i].verse,
          text: this.verses[i].text,
        });
      }
    }

    const contextAfter: QuranVerse[] = [];
    for (let i = best.endIdx + 1; i <= Math.min(this.verses.length - 1, best.endIdx + 2); i++) {
      if (this.verses[i].chapter === startObj.chapter) {
        contextAfter.push({
          chapter: this.verses[i].chapter,
          verse: this.verses[i].verse,
          text: this.verses[i].text,
        });
      }
    }

    return {
      chapter: startObj.chapter,
      chapterName: chapterMeta?.arabicname?.replace(/\s+/g, ' ').trim() || `سورة ${startObj.chapter}`,
      revelation: chapterMeta?.revelation === 'Mecca' ? 'مكية' : 'مدنية',
      startVerse: startObj.verse,
      endVerse: endObj.verse,
      startWordIndex: best.startWordIndex,
      startedMidAyah: best.startWordIndex > 0,
      page: verseMeta?.page || 1,
      juz: verseMeta?.juz || 1,
      hizb,
      quarter: quarterInHizb,
      thumnLabel,
      confidence: Number(best.ratio.toFixed(2)),
      matchedVerses,
      contextBefore,
      contextAfter,
    };
  }

  /**
   * Deterministic word-level Levenshtein alignment between spoken STT tokens
   * and the authentic Warsh reference verses. Never modifies the Warsh text.
   */
  public alignWordsWithWarsh(
    rawTranscript: string,
    position: RecitationPosition
  ): AlignmentToken[] {
    this.load();
    const { words: spokenNorm } = stripOpeningFormula(tokenizeNormalized(rawTranscript));
    const spokenRawAll = rawTranscript.split(/\s+/).filter(Boolean);
    const { strippedCount } = stripOpeningFormula(tokenizeNormalized(rawTranscript));
    const spokenDisplay = spokenRawAll.slice(strippedCount);

    const expectedEntries: { raw: string; norm: string; chapter: number; verse: number }[] = [];
    position.matchedVerses.forEach((v, vi) => {
      const words = splitRawWords(v.text);
      words.forEach((raw, wi) => {
        if (vi === 0 && wi < position.startWordIndex) return;
        const norm = normalizeArabicWord(raw);
        if (norm) {
          expectedEntries.push({ raw, norm, chapter: v.chapter, verse: v.verse });
        }
      });
    });

    if (expectedEntries.length === 0 || spokenNorm.length === 0) return [];

    // Cap alignment matrix for safety on very long recordings
    const maxLen = 220;
    const exp = expectedEntries.slice(0, maxLen);
    const spk = spokenNorm.slice(0, maxLen);
    const spkDisp = spokenDisplay.slice(0, maxLen);

    const m = exp.length;
    const n = spk.length;
    const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
    const op: ('match' | 'sub' | 'del' | 'ins')[][] = Array.from({ length: m + 1 }, () =>
      new Array(n + 1).fill('match')
    );

    for (let i = 1; i <= m; i++) {
      dp[i][0] = i;
      op[i][0] = 'del';
    }
    for (let j = 1; j <= n; j++) {
      dp[0][j] = j;
      op[0][j] = 'ins';
    }

    for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= n; j++) {
        const sim = similarityScore(exp[i - 1].norm, spk[j - 1]);
        const subCost = sim >= 0.72 ? 0 : 1;
        const costMatch = dp[i - 1][j - 1] + subCost;
        const costDel = dp[i - 1][j] + 1;
        const costIns = dp[i][j - 1] + 1;

        if (costMatch <= costDel && costMatch <= costIns) {
          dp[i][j] = costMatch;
          op[i][j] = sim >= 0.72 ? 'match' : 'sub';
        } else if (costDel <= costIns) {
          dp[i][j] = costDel;
          op[i][j] = 'del';
        } else {
          dp[i][j] = costIns;
          op[i][j] = 'ins';
        }
      }
    }

    const result: AlignmentToken[] = [];
    let i = m;
    let j = n;
    while (i > 0 || j > 0) {
      const action = op[i][j];
      if (action === 'match') {
        result.push({
          type: 'match',
          expected: exp[i - 1].raw,
          spoken: spkDisp[j - 1] || spk[j - 1],
          chapter: exp[i - 1].chapter,
          verse: exp[i - 1].verse,
        });
        i--;
        j--;
      } else if (action === 'sub') {
        result.push({
          type: 'substitution',
          expected: exp[i - 1].raw,
          spoken: spkDisp[j - 1] || spk[j - 1],
          chapter: exp[i - 1].chapter,
          verse: exp[i - 1].verse,
        });
        i--;
        j--;
      } else if (action === 'del') {
        result.push({
          type: 'omission',
          expected: exp[i - 1].raw,
          chapter: exp[i - 1].chapter,
          verse: exp[i - 1].verse,
        });
        i--;
      } else {
        result.push({
          type: 'addition',
          spoken: spkDisp[j - 1] || spk[j - 1],
        });
        j--;
      }
    }

    return result.reverse();
  }

  /**
   * Returns an authentic, verbatim Warsh verse directly from quran-warsh.json
   * for آية اليوم (daily), آية الوقت (time), or آية عشوائية (random).
   * Zero AI generation or modification.
   */
  public getFeaturedVerse(mode: 'daily' | 'time' | 'random', hour = new Date().getHours()): {
    chapter: number;
    chapterName: string;
    verse: number;
    text: string;
    mode: 'daily' | 'time' | 'random';
    label: string;
  } {
    this.load();

    const generalRefs: [number, number][] = [
      [54, 17], // ولقد يسرنا القرآن للذكر
      [13, 28], // ألا بذكر الله تطمئن القلوب
      [94, 6],  // إن مع العسر يسرا
      [2, 286], // لا يكلف الله نفسا إلا وسعها
      [2, 152], // فاذكروني أذكركم
      [39, 53], // قل يا عبادي الذين أسرفوا
      [93, 5],  // ولسوف يعطيك ربك فترضى
      [16, 97], // من عمل صالحا من ذكر أو أنثى
      [65, 3],  // ومن يتوكل على الله فهو حسبه
      [40, 60], // ادعوني أستجب لكم
      [20, 114], // وقل رب زدني علما
      [17, 9],  // إن هذا القرآن يهدي للتي هي أقوم
      [3, 139], // ولا تهنوا ولا تحزنوا
      [29, 69], // والذين جاهدوا فينا
      [55, 60], // هل جزاء الإحسان إلا الإحسان
    ];

    const timeBuckets: { match: (h: number) => boolean; label: string; refs: [number, number][] }[] = [
      {
        match: (h) => h >= 4 && h < 11,
        label: 'آية الصباح',
        refs: [
          [17, 78], // إن قرآن الفجر كان مشهودا
          [81, 18], // والصبح إذا تنفس
          [20, 130], // وقبل طلوع الشمس
          [30, 17], // حين تمسون وحين تصبحون
        ],
      },
      {
        match: (h) => h >= 11 && h < 16,
        label: 'آية النهار',
        refs: [
          [73, 7],  // إن لك في النهار سبحا طويلا
          [16, 97], // فلنحيينه حياة طيبة
          [2, 152], // فاذكروني أذكركم
          [54, 17], // ولقد يسرنا القرآن للذكر
        ],
      },
      {
        match: (h) => h >= 16 && h < 20,
        label: 'آية المساء',
        refs: [
          [103, 1], // والعصر
          [50, 39], // وقبل الغروب
          [30, 17], // حين تمسون وحين تصبحون
          [13, 28], // ألا بذكر الله تطمئن القلوب
        ],
      },
      {
        match: () => true,
        label: 'آية الليل',
        refs: [
          [73, 4],  // ورتل القرآن ترتيلا
          [73, 6],  // إن ناشئة الليل هي أشد وطئا
          [17, 79], // ومن الليل فتهجد به نافلة لك
          [76, 26], // ومن الليل فاسجد له وسبحه
        ],
      },
    ];

    let chosen: [number, number] = generalRefs[0];
    let label = 'آية اليوم';

    if (mode === 'time') {
      const bucket = timeBuckets.find((b) => b.match(hour)) || timeBuckets[timeBuckets.length - 1];
      label = bucket.label;
      const dayNum = Math.floor(Date.now() / 86_400_000);
      chosen = bucket.refs[dayNum % bucket.refs.length];
    } else if (mode === 'random') {
      label = 'آية مختارة';
      const idx = Math.floor(Math.random() * generalRefs.length);
      chosen = generalRefs[idx];
    } else {
      label = 'آية اليوم';
      const dayNum = Math.floor(Date.now() / 86_400_000);
      chosen = generalRefs[dayNum % generalRefs.length];
    }

    const found = this.getVerse(chosen[0], chosen[1]) || this.getVerse(13, 28)!;
    return {
      chapter: found.chapter,
      chapterName: this.getChapterName(found.chapter),
      verse: found.verse,
      text: found.text,
      mode,
      label,
    };
  }
}

export const warshCorpus = new WarshQuranCorpus();
