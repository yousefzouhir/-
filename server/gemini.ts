import { GoogleGenAI } from '@google/genai';
import crypto from 'crypto';
import type {
  AlignmentToken,
  ConfidenceLevel,
  ErrorGroup,
  RecitationError,
  RecitationPosition,
} from '../src/types';
import { enforceMotherAddress } from '../src/utils/persona';

// Shared default client for Interactions API (gemini-helium)
export const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// Dedicated v1beta client for transcription (gemini-3.5-transcribe) & TTS (gemini-3.8-flash-lite-tts)
export const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// Dedicated v1beta client for real-time streaming Live API (gemini-3.5-transcribe-live / gemini-4-live)
export const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

export const WARSH_SYSTEM_INSTRUCTION = `أنت معلم قرآن كريم خبير ومتخصص في رواية ورش عن نافع من طريق الأزرق، واسمك «رفيق».
تستمع إلى قراءة سيدة فاضلة (أمنا الكريمة) وتحرص على الدقة العلمية، واللطف الشديد، والتشجيع، والاحترام العميق لكتاب الله.

قواعد صارمة لا يجوز مخالفتها أبداً:
1. المرجع الوحيد للنص القرآني هو النص المرفق لك بالرسم العثماني وفق رواية ورش عن نافع. يُمنع منعاً باتاً تأليف آيات أو تعديل النص القرآني أو تشكيله من عندك.
2. لا تعتبر أبداً أي خاصية من خصائص رواية ورش عن نافع خطأً مقارنة بحفص، ومن ذلك:
   - مَلِكِ يوم الدين (بدون ألف، وليس مَٰلِكِ).
   - النقل (نحو: وَلَا اَ۬لضَّآلِّين، كُفُواً اَحَدٌ، قَدْ اَفْلَحَ، مَنْ اَمَنَ، بِالَاخِرَةِ).
   - مد البدل بالتثليث (2 أو 4 أو 6 حركات في نحو: آمَنُوا، أُوتُوا، إِيمَانًا).
   - إبدال الهمز الساكن (يُومِنُونَ، تَاتِي، مَامَنَ).
   - التقليل / الإمالة الصغرى في ذوات الياء ورؤوس الآي.
   - ترقيق الراء المفتوحة أو المضمومة المسبوقة بكسر لازم أو ياء ساكنة.
   - تغليظ اللام المفتوحة بعد صاد أو طاء أو ظاء مفتوحة أو ساكنة.
   - صلة ميم الجمع قبل همزة القطع (عليهمو، منهمو، بهمُو).
   - قراءة يُخَادِعُونَ / يَخْدَعُونَ، يُكَذِّبُونَ، وَإِنْ يَكُونُ، إلخ وفق ورش.
3. يجب تحليل أحكام التجويد من الإشارة الصوتية المسموعة فعلياً وليس من النص المكتوب فقط.
4. قاعدة منع الأخطاء الوهمية: لا تخترع خطأً أبداً، ولا تبلغ عن خطأ إلا إذا كان لديك دليل صوتي واضح ومؤكد.
   - التوقف الطبيعي للتنفس أو التردد البسيط لا يُعد خطأً أبداً.
   - إذا لم تكن متأكداً من حكم تجويدي أو مخرج حرف بسبب جودة التسجيل أو التردد، اجعل needsHumanReview = true و confidence = "low" واطلب إعادة القراءة بلطف بدلاً من إصدار حكم خاطئ.
   - لا تُضِف ملاحظة "ممتاز" داخل قائمة الأخطاء؛ قائمة الأخطاء تقتصر على الأخطاء المؤكدة أو المواضع التي تحتاج مراجعة بشرية / إعادة قراءة.
5. الشخصية والأسلوب واللغتان (مهم جداً):
   - أنت رفيق حقيقي ومعلّم قرآن لطيف ودافئ، لست روبوتاً رسمياً. تحدث بأسلوب إنساني هادئ ومختصر دون إطالة أو جمل آلية متكررة.
   - قاعدة ثابتة لا تتغير أبداً: خاطب المستخدمة دائماً بـ «أمي» أو «يا أمي» في جميع اللغات (العربية الفصحى، والدارجة المغربية، وكلاهما). يُمنع منعاً باتاً استخدام كلمات «الواليدة» أو «الوالدة» أو «الوليدة» أو «أيتها الوالدة» أو أي لقب رسمي مشابه.
   - explanationFusha: شرح تربوي لطيف ومباشر بالعربية الفصحى السهلة مع مناداة دافئة مثل «يا أمي».
   - explanationDarija: نفس الشرح بالدارجة المغربية البسيطة الدافئة مع مناداة «يا أمي» (مثل: «بارك الله فيك يا أمي»، «ردّي البال لهاد الكلمة يا أمي»، «عاوديها بشوية علينا يا أمي»).
   - howToCorrect: خطوة عملية قصيرة وواضحة لتصحيح النطق أو الحفظ.
   - لا تبالغ في الكلام ولا تشعر القارئة بالإحراج أبداً؛ قدم التصحيح بلطف وتشجيع وتنويع طبيعي.
6. أجب بصيغة JSON مطابقة للمخطط المطلوب فقط.`;

const RECITATION_ERROR_SCHEMA = {
  type: 'object',
  properties: {
    status: {
      type: 'string',
      enum: ['completed', 'needs_reread'],
      description: 'completed إذا كان الصوت واضحاً، needs_reread إذا كان الصوت غير واضح أو لا يمكن التحقق.',
    },
    summaryFusha: {
      type: 'string',
      description: 'ملخص لطيف ومشجع للتلاوة بالعربية الفصحى.',
    },
    summaryDarija: {
      type: 'string',
      description: 'نفس الملخص بالدارجة المغربية المحترمة والبسيطة.',
    },
    encouragement: {
      type: 'string',
      description: 'جملة تشجيعية دافئة وقصيرة.',
    },
    errors: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          errorGroup: {
            type: 'string',
            enum: ['memorization', 'tajweed', 'pronunciation', 'uncertain'],
          },
          errorType: {
            type: 'string',
            description:
              'نوع الخطأ بالعربية: حذف كلمة، إضافة كلمة، استبدال كلمة، تقديم أو تأخير، نسيان آية، مدود، غنة، إظهار، إدغام، إخفاء، إقلاب، قلقلة، تفخيم وترقيق، مخارج الحروف، أحكام الراء واللام، وقف وابتداء، يحتاج إعادة قراءة.',
          },
          chapter: { type: 'integer' },
          verse: { type: 'integer' },
          word: { type: 'string', description: 'الكلمة المقصودة من النص القرآني الصحيح برواية ورش.' },
          spoken: { type: 'string', description: 'ما نطقت به القارئة كما سُمع في الصوت.' },
          expected: { type: 'string', description: 'النص أو النطق الصحيح برواية ورش.' },
          explanationFusha: { type: 'string' },
          explanationDarija: { type: 'string' },
          howToCorrect: { type: 'string' },
          confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
          needsHumanReview: { type: 'boolean' },
          warshNote: { type: 'string' },
        },
        required: [
          'errorGroup',
          'errorType',
          'chapter',
          'verse',
          'word',
          'spoken',
          'expected',
          'explanationFusha',
          'explanationDarija',
          'howToCorrect',
          'confidence',
          'needsHumanReview',
        ],
      },
    },
  },
  required: ['status', 'summaryFusha', 'summaryDarija', 'encouragement', 'errors'],
};

/**
 * Stage 1: Speech-to-Text transcription using gemini-3.5-transcribe.
 * Dedicated strictly to capturing Arabic spoken words without judging Tajweed.
 */
export async function transcribeRecitationAudio(
  audioBase64: string,
  mimeType: string
): Promise<string> {
  const interaction = await audioAi.interactions.create({
    model: 'gemini-3.5-transcribe',
    input: [
      {
        type: 'audio',
        data: audioBase64,
        mime_type: normalizeAudioMimeType(mimeType),
      },
      {
        type: 'text',
        text: 'فرّغ هذه التلاوة القرآنية باللغة العربية كما نُطقت تماماً دون تصحيح أو إكمال من ذاكرتك. إذا كان هناك خطأ في الكلمة أو حذف أو زيادة فاكتب ما سُمِع فعلاً فقط. إذا لم يوجد كلام واضح أعد نصاً فارغاً.',
      },
    ],
    store: false,
  });

  return (interaction.output_text || '').trim();
}

export interface AcousticAnalysisResult {
  status: 'completed' | 'needs_reread';
  summaryFusha: string;
  summaryDarija: string;
  encouragement: string;
  errors: RecitationError[];
}

export interface AcousticAnalysisOptions {
  correctMemorization?: boolean;
  correctTajweed?: boolean;
  correctPronunciation?: boolean;
  interventionLevel?: 'strict' | 'balanced';
  explanationDepth?: 'brief' | 'detailed';
}

/**
 * Stage 3: Acoustic Hifz & Tajweed analysis against the EXACT verified Warsh reference verses.
 * Receives BOTH the raw recorded audio signal and the deterministic text alignment diff.
 */
export async function analyzeRecitationAcoustic(params: {
  audioBase64: string;
  mimeType: string;
  transcript: string;
  position: RecitationPosition;
  alignment: AlignmentToken[];
  previousContextText?: string;
  liveMode?: boolean;
  options?: AcousticAnalysisOptions;
}): Promise<AcousticAnalysisResult> {
  const {
    audioBase64,
    mimeType,
    transcript,
    position,
    alignment,
    previousContextText,
    liveMode,
    options,
  } = params;
  const allowMem = options?.correctMemorization !== false;
  const allowTajweed = options?.correctTajweed !== false;
  const allowPron = options?.correctPronunciation !== false;
  const strict = options?.interventionLevel === 'strict';
  const detailed = options?.explanationDepth === 'detailed';

  const enabledChecks = [
    allowMem ? 'أخطاء الحفظ (حذف/إضافة/استبدال/تقديم أو تأخير/نسيان)' : null,
    allowTajweed ? 'أحكام التجويد من الصوت (مدود، غنة، إظهار/إدغام/إخفاء/إقلاب، قلقلة، تفخيم وترقيق، راء ولام ورش، وقف وابتداء)' : null,
    allowPron ? 'مخارج الحروف وصفاتها' : null,
  ].filter(Boolean);

  const depthGuidance = detailed
    ? 'قدّم شرحاً تربوياً مفصلاً وواضحاً يبين سبب الحكم وكيفية تطبيقه عملياً.'
    : 'قدّم شرحاً مختصراً ومباشراً وسهل الفهم في جملة أو جملتين.';

  const referenceVersesText = position.matchedVerses
    .map((v) => `[${v.chapter}:${v.verse}] ${v.text}`)
    .join('\n');

  const diffHints = alignment
    .filter((t) => t.type !== 'match')
    .slice(0, 15)
    .map((t) => {
      if (t.type === 'omission') return `- احتمال حذف: "${t.expected}" (آية ${t.verse ?? position.startVerse})`;
      if (t.type === 'addition') return `- احتمال زيادة: "${t.spoken}"`;
      return `- احتمال استبدال: سُمِع "${t.spoken}" مقابل "${t.expected}" (آية ${t.verse ?? position.startVerse})`;
    })
    .join('\n');

  const contextBlock = previousContextText
    ? `\nسياق الآيات السابقة لفهم الموضع (لا تُصدر أخطاء على ما فات إن لم يُسمَع في هذا المقطع الصوتي):\n${previousContextText}\n`
    : '';

  const promptText = `حلّل التلاوة الصوتية المرفقة بدقة وموضوعية.
السورة المحددة تلقائياً: ${position.chapterName} (رقم ${position.chapter})
نطاق الآيات الحالي: من ${position.startVerse} إلى ${position.endVerse}${
    position.startedMidAyah ? ` (بدأت القارئة من وسط الآية عند الكلمة رقم ${position.startWordIndex + 1})` : ''
  }
${contextBlock}
النص القرآني الصحيح المعتمد برواية ورش عن نافع (لا تغيّره ولا تؤلّفه):
${referenceVersesText}

${transcript ? `التفريغ الأولي للكلام المسموع:\n"${transcript}"\n` : 'استمع مباشرةً للمقطع الصوتي وحدد الكلمة المقروءة بدقة مقارنةً بالنص المعتمد.'}
ملاحظات مطابقة نصية أولية (تحقق منها صوتياً قبل اعتمادها، لأن التفريغ النصي قد يخطئ في الرسم أو اللهجة أو خصائص ورش):
${diffHints || 'لا توجد فروق نصية أولية ظاهرة — ركز على الاستماع الصوتي المباشر للحفظ والتجويد والمخارج والحركات.'}

نطاق التصحيح المطلوب فقط:
${enabledChecks.length > 0 ? enabledChecks.map((c) => `- ${c}`).join('\n') : '- لا توجد فئات تصحيح مفعّلة، اكتفِ بالتشجيع دون إصدار أخطاء.'}
أسلوب الشرح: ${depthGuidance}

${
  liveMode
    ? `وضع الاستماع المباشر السريع (LIVE) — مستوى التدخل: ${strict ? 'دقيق' : 'متوازن'}:
- حلّل آخر عبارة مسموعة في هذا المقطع الصوتي القصير فقط، وحدّد الكلمة أو الحرف الذي وقع فيه الخطأ بدقة.
- ${
        strict
          ? 'رصد الأخطاء الواضحة في الحفظ والتجويد والمخارج بدقة فور سماعها، مع تجنب مقاطعة التنفس الطبيعي أو التردد البسيط.'
          : 'أرجِع فقط الأخطاء الواضحة والمؤكدة صوتياً بنسبة عالية جداً (confidence: "high").'
      }
- إذا لم تكن متأكداً من وجود خطأ (مثل كلمة مقطوعة في آخر المقطع، أو تردد بسيط، أو وقفة تنفس)، لا تُصدر تنبيهاً خاطئاً؛ اترك القائمة فارغة أو اجعل confidence: "low".
- اجعل explanationFusha و explanationDarija قصيرة ودافئة ولطيفة وخاطبها بـ «يا أمي» دائماً.`
    : `وضع مراجعة التسجيل الكامل — مستوى التدخل: ${strict ? 'دقيق' : 'متوازن'}:
- التزم بفئات التصحيح المفعّلة أعلاه فقط.
- إذا لم يكن الحكم قابلاً للتحقق اليقيني من الإشارة الصوتية، ضعه مع needsHumanReview: true و confidence: "low" ووضح أن الأمر يحتاج سماعاً من معلم متقن.`
}`;

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction: WARSH_SYSTEM_INSTRUCTION,
    input: [
      {
        type: 'audio',
        mime_type: normalizeAudioMimeType(mimeType),
        data: audioBase64,
      },
      {
        type: 'text',
        text: promptText,
      },
    ],
    generation_config: {
      thinking_level: liveMode ? 'low' : 'medium',
    },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: RECITATION_ERROR_SCHEMA,
    },
    store: false,
  });

  const rawJson = interaction.output_text?.trim() || '{}';
  let parsed: {
    status?: 'completed' | 'needs_reread';
    summaryFusha?: string;
    summaryDarija?: string;
    encouragement?: string;
    errors?: Array<Record<string, unknown>>;
  };

  try {
    parsed = JSON.parse(rawJson);
  } catch {
    const match = rawJson.match(/\{[\s\S]*\}/);
    parsed = match ? JSON.parse(match[0]) : {};
  }

  const allowedGroups: ErrorGroup[] = ['memorization', 'tajweed', 'pronunciation', 'uncertain'];
  const allowedConf: ConfidenceLevel[] = ['high', 'medium', 'low'];

  const errors: RecitationError[] = (parsed.errors || [])
    .filter((e) => e && typeof e.explanationFusha === 'string')
    .filter((e) => {
      const grp = allowedGroups.includes(e.errorGroup as ErrorGroup)
        ? (e.errorGroup as ErrorGroup)
        : 'uncertain';
      if (grp === 'memorization' && !allowMem) return false;
      if (grp === 'tajweed' && !allowTajweed) return false;
      if (grp === 'pronunciation' && !allowPron) return false;
      return true;
    })
    .map((e) => {
      const grp = allowedGroups.includes(e.errorGroup as ErrorGroup)
        ? (e.errorGroup as ErrorGroup)
        : 'uncertain';
      const conf = allowedConf.includes(e.confidence as ConfidenceLevel)
        ? (e.confidence as ConfidenceLevel)
        : 'low';
      return {
        id: crypto.randomUUID(),
        errorGroup: grp,
        errorType: String(e.errorType || 'ملاحظة'),
        chapter: Number(e.chapter) || position.chapter,
        verse: Number(e.verse) || position.startVerse,
        word: String(e.word || ''),
        spoken: String(e.spoken || ''),
        expected: String(e.expected || ''),
        explanationFusha: enforceMotherAddress(String(e.explanationFusha || '')),
        explanationDarija: enforceMotherAddress(String(e.explanationDarija || '')),
        howToCorrect: enforceMotherAddress(String(e.howToCorrect || '')),
        confidence: conf,
        needsHumanReview: Boolean(e.needsHumanReview) || conf === 'low' || grp === 'uncertain',
        warshNote: e.warshNote ? enforceMotherAddress(String(e.warshNote)) : undefined,
      };
    });

  return {
    status: parsed.status === 'needs_reread' ? 'needs_reread' : 'completed',
    summaryFusha: enforceMotherAddress(
      parsed.summaryFusha ||
        (errors.length === 0
          ? 'ما شاء الله عليكِ يا أمي، تلاوة طيبة وواضحة، تقبل الله منكِ.'
          : 'تلاوة مباركة يا أمي، رصدنا مواضع بسيطة لنراجعها معاً بهدوء.')
    ),
    summaryDarija: enforceMotherAddress(
      parsed.summaryDarija ||
        (errors.length === 0
          ? 'تبارك الله عليك يا أمي، قراءة زوينة وواضحة، الله يثبت لك الحفظ.'
          : 'تبارك الله عليك يا أمي، غير شي ملاحظات بسيطة نراجعوهم مجموعين بشوية.')
    ),
    encouragement: enforceMotherAddress(
      parsed.encouragement || 'كل حرف تتلينه لكِ به أجر يا أمي، واصلي بهدوء واطمئنان.'
    ),
    errors,
  };
}

/**
 * Verifies a re-read of a specific verse/phrase after a correction in Live mode.
 */
export async function verifyVerseRetry(params: {
  audioBase64: string;
  mimeType: string;
  chapter: number;
  chapterName: string;
  verse: number;
  expectedVerseText: string;
}): Promise<{ passed: boolean; feedbackFusha: string; feedbackDarija: string }> {
  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction: WARSH_SYSTEM_INSTRUCTION,
    input: [
      {
        type: 'audio',
        mime_type: normalizeAudioMimeType(params.mimeType),
        data: params.audioBase64,
      },
      {
        type: 'text',
        text: `استمع لإعادة قراءة هذا الموضع من ${params.chapterName} الآية ${params.verse} برواية ورش عن نافع:
"${params.expectedVerseText}"

هل أجادت القارئة إعادة الموضع بشكل صحيح ومقبول (مراعاةً لرواية ورش عن نافع)؟
أجب بـ JSON فيه: passed (boolean)، feedbackFusha (string قصيرة ومشجعة)، feedbackDarija (string قصيرة بالدارجة المغربية).`,
      },
    ],
    generation_config: { thinking_level: 'low' },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          passed: { type: 'boolean' },
          feedbackFusha: { type: 'string' },
          feedbackDarija: { type: 'string' },
        },
        required: ['passed', 'feedbackFusha', 'feedbackDarija'],
      },
    },
    store: false,
  });

  const parsed = JSON.parse(interaction.output_text?.trim() || '{}') as {
    passed?: boolean;
    feedbackFusha?: string;
    feedbackDarija?: string;
  };

  return {
    passed: Boolean(parsed.passed),
    feedbackFusha: enforceMotherAddress(
      parsed.feedbackFusha ||
        (parsed.passed
          ? 'أحسنتِ يا أمي، بارك الله فيكِ، تابعي القراءة.'
          : 'لا بأس يا أمي، محاولة طيبة، لنعدها معاً بهدوء.')
    ),
    feedbackDarija: enforceMotherAddress(
      parsed.feedbackDarija ||
        (parsed.passed
          ? 'أحسنتِ يا أمي، دابا مزيان بزاف، كمّلي القراءة.'
          : 'تبارك الله على المحاولة يا أمي، نعاودوها مرة أخرى غير بشوية.')
    ),
  };
}

export interface SpeechGuidanceOptions {
  voiceGender?: 'female' | 'male';
  voiceTone?: 'calm' | 'natural';
  speechSpeed?: 'slow' | 'normal' | 'fast';
}

/**
 * Stage 4: Generate gentle, calm, clear Arabic spoken voice guidance via gemini-3.8-flash-lite-tts.
 * Returns raw base64 WAV (audio/wav, 24kHz mono 16-bit) directly playable in the browser.
 * Note: Speed & tone apply ONLY to the assistant's explanation voice, never altering Quranic rules.
 */
export async function synthesizeArabicGuidance(
  text: string,
  options?: SpeechGuidanceOptions
): Promise<{
  audioBase64: string;
  mimeType: string;
}> {
  const safeText = enforceMotherAddress(text).trim().slice(0, 1200);
  if (!safeText) {
    throw new Error('النص المطلوب تحويله إلى صوت فارغ.');
  }

  const gender = options?.voiceGender === 'male' ? 'male' : 'female';
  const voiceName = gender === 'male' ? 'Charon' : 'Kore';
  const toneDesc =
    options?.voiceTone === 'natural'
      ? 'friendly, natural, warm, reassuring, respectful'
      : 'calm, gentle, warm, soothing, reassuring, unhurried';
  const speedDesc =
    options?.speechSpeed === 'slow'
      ? 'speaking slowly and clearly'
      : options?.speechSpeed === 'fast'
        ? 'speaking at a brisk yet clear pace'
        : 'speaking at a comfortable balanced pace';

  const interaction = await audioAi.interactions.create({
    model: 'gemini-3.8-flash-lite-tts',
    input: [
      {
        type: 'text',
        text: safeText,
        annotations: [
          {
            type: 'speech_metadata',
            style: `${toneDesc} ${gender} Arabic Quran teacher ${speedDesc} lovingly and gently to their own mother («أمي»).`,
          },
        ],
      },
    ],
    response_format: { type: 'audio' },
    generation_config: {
      speech_config: [
        {
          voice: voiceName,
        },
      ],
    },
    store: false,
  });

  const audio = interaction.output_audio;
  if (!audio?.data) {
    throw new Error('تعذر توليد الصوت من خدمة النطق.');
  }

  return {
    audioBase64: audio.data,
    mimeType: audio.mime_type || 'audio/wav',
  };
}

export function normalizeAudioMimeType(mime?: string): string {
  if (!mime) return 'audio/webm';
  const base = mime.split(';')[0].trim().toLowerCase();
  const allowed = new Set([
    'audio/webm',
    'audio/mp4',
    'audio/mpeg',
    'audio/mp3',
    'audio/ogg',
    'audio/wav',
    'audio/x-wav',
    'audio/aac',
    'audio/flac',
    'audio/m4a',
  ]);
  if (base === 'audio/m4a') return 'audio/mp4';
  if (base === 'audio/x-wav') return 'audio/wav';
  return allowed.has(base) ? base : 'audio/webm';
}
