/**
 * Warm, human, non-repeating Arabic phrasing for Rafiq.
 * Strict rule: ALWAYS address the user as «أمي» or «يا أمي» in Fusha, Darija, and combined modes.
 * Never use formal/distant forms such as «الوالدة» or «الواليدة».
 */

export type PersonaSituation =
  | 'startReading'
  | 'errorLeadFusha'
  | 'errorLeadDarija'
  | 'retrySuccessFusha'
  | 'retrySuccessDarija'
  | 'hesitation'
  | 'reviewCompleteFusha'
  | 'reviewCompleteDarija';

const PHRASE_BANK: Record<PersonaSituation, readonly string[]> = {
  startReading: [
    'بسم الله يا أمي، أنا معكِ، تفضلي ابدئي.',
    'توكلنا على الله يا أمي، أستمع إليكِ بكل هدوء.',
    'على بركة الله يا أمي، ابدئي القراءة متى شئتِ.',
    'أنا معكِ يا أمي، خذي نفسكِ وابدئي بهدوء.',
  ],
  errorLeadFusha: [
    'لحظة يا أمي، دعينا نصحح هذا الموضع معاً.',
    'على مهل يا أمي، نراجع هذه الكلمة بهدوء.',
    'توقفي قليلاً يا أمي، هناك موضع صغير نضبطه معاً.',
    'دعينا نتثبت من هذا الموضع يا أمي بكل لطف.',
  ],
  errorLeadDarija: [
    'لحظة يا أمي، نصححو هاد الموضع مجموعين بشوية.',
    'غير بلاتي يا أمي، نراجعو هاد الكلمة بهدوء.',
    'وقفي شوية يا أمي، نتأكدو من هاد الموضع مع بعض.',
    'بشوية علينا يا أمي، كاين موضع صغير نضبطوه دابا.',
  ],
  retrySuccessFusha: [
    'أحسنتِ يا أمي، بارك الله فيكِ، تابعي.',
    'ما شاء الله عليكِ يا أمي، نطق جميل وواضح، كمّلي.',
    'جميل جداً يا أمي، ثبت الله القرآن في صدركِ، واصلي.',
    'رائع يا أمي، ضبطتِها بإتقان، تابعي القراءة.',
  ],
  retrySuccessDarija: [
    'أحسنتِ يا أمي، بارك الله فيكِ، كمّلي القراءة.',
    'تبارك الله عليك يا أمي، دابا مزيان بزاف، تابعي.',
    'زوين بزاف يا أمي، الله يثبت لك الحفظ، كمّلي.',
    'يعطيك الصحة يا أمي، نطقتيها مزيان، واصلي بهدوء.',
  ],
  hesitation: [
    'خذي وقتكِ يا أمي، أنا أستمع إليكِ.',
    'لا تستعجلي يا أمي، على مهلكِ تماماً.',
    'خذي نفساً هادئاً يا أمي، أنا معكِ.',
    'متى كنتِ مستعدة يا أمي، تابعي بهدوء.',
  ],
  reviewCompleteFusha: [
    'ما شاء الله عليكِ يا أمي، تقبل الله منكِ.',
    'بارك الله فيكِ يا أمي، مراجعة طيبة ومباركة.',
    'أحسن الله إليكِ يا أمي، جعل الله كل حرف نوراً لكِ.',
    'تقبل الله منكِ يا أمي، وثبّت القرآن في قلبكِ.',
  ],
  reviewCompleteDarija: [
    'تبارك الله عليك يا أمي، الله يتقبل منك.',
    'بارك الله فيك يا أمي، مراجعة مباركة وزوينة.',
    'الله يوفقك يا أمي، كل حرف عندك فيه أجر كبير.',
    'ما شاء الله عليك يا أمي، الله يثبت لك الحفظ.',
  ],
};

const lastIndexBySituation = new Map<PersonaSituation, number>();

export function pickPersonaPhrase(situation: PersonaSituation): string {
  const list = PHRASE_BANK[situation];
  if (list.length === 1) return list[0];
  const prev = lastIndexBySituation.get(situation) ?? -1;
  let next = (prev + 1 + Math.floor(Math.random() * (list.length - 1))) % list.length;
  if (next === prev) next = (prev + 1) % list.length;
  lastIndexBySituation.set(situation, next);
  return list[next];
}

/**
 * Normalizes any accidental formal/distant mother-address terms into «يا أمي» / «أمي».
 */
export function enforceMotherAddress(text: string): string {
  if (!text) return text;
  return text
    .replace(/أيتها\s+ال(?:واليدة|والدة|وليدة)/g, 'يا أمي')
    .replace(/أ\s*ال(?:واليدة|والدة|وليدة)/g, 'يا أمي')
    .replace(/يا\s*ال(?:واليدة|والدة|وليدة)/g, 'يا أمي')
    .replace(/ال(?:واليدة|والدة|وليدة)/g, 'أمي')
    .replace(/\s{2,}/g, ' ')
    .trim();
}
