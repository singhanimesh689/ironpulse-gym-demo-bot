// Language helpers shared by the member bot, the keyword (mock) receptionist and user-facing error text.
// detectLang(text) -> 'en' | 'hinglish' (Hindi in Roman script) | 'hi' (Devanagari) | 'kn' (Kannada).

// Hinglish words that are not normal English words (no 'raat': it squeezes to 'rat'). Compared after squeezing repeated letters (aaj = aj).
const STRONG = `kya kyaa kyu kyun kyon hai hain kitna kitni kitne kab kahan kaha kidhar kaise kaisa kaisi kaun kon
  batao bata btao bataiye bataye batana chahiye chaiye chahie chahta chahti karna karni krna karo kro karke karwana karu karun
  aap aapka aapki aapke apka apki apke apna apni apne mujhe muje mujhko mera meri mere mra humko hamara hamare hum tum tera teri
  nahi nahin nhi haan ji jee bhai bhaiya bhaiyya yaar yar didi namaste namaskar pranam pranaam subah shaam sham aaj kal abhi
  kuch kuchh sab wala wali wale hoga hogi milega milegi chalega theek thik accha acha achha bilkul dikhao dikhado dikha dikhaiye
  likh likho likhdo lagao laga lagado lagana gaya gayi gya gyi aaya aayi aaye aya pahunch pahuncha pahunchi pohoch pahuch
  kasrat vyayam khana khaana khau khaun khaoon khaye khayen wajan vajan vazan wazan kam zyada jyada paise paisa rupaye rupay
  lena leni dena deni bharna bharni madad sakte sakta sakti kaam wahan yahan hua hui hue raha rahi rahe chalo aana jaana baje
  khulta khulti khulega lakshya hazri haziri hajri hazari kitna dijiye bataiyega hoon hun mein
  kaunsa kaunse konsa kardo dedo batado batade likhdo dikhado bharo ghata badha milta milti hota hoti
  lagega lagegi jayega pehle rehne chahte chahenge bhejo bhejiye bhej shukriya dhanyavad dhanyawad`
  .split(/\s+/).filter(Boolean);
// Short Hindi glue words: only count when at least two appear ("check in kar do"), since some are English too.
const WEAK = new Set(['ka', 'ki', 'ke', 'ko', 'se', 'do', 'ho', 'na', 'kar', 'kr', 'de', 'le', 'aa', 'ja', 'hu', 'tha', 'thi']);
const squeeze = (w) => w.replace(/(.)\1+/g, '$1');
const STRONG_SQ = new Set(STRONG.map(squeeze));

/**
 * Lowercase + canonical form for matching: Devanagari digits -> 0-9, nukta dropped (ज़ = ज), chandrabindu ->
 * anusvara (कहाँ = कहां), 3+ repeated letters -> 2 ("helllooo" -> "helloo"), edge punctuation trimmed.
 */
function normalize(text) {
  const s = String(text || '')
    .normalize('NFD').replace(/़/g, '').normalize('NFC')
    .replace(/ँ/g, 'ं')
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x966))
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/(\p{L})\1{2,}/gu, '$1$1')
    .replace(/\s+/g, ' ')
    .trim();
  return s.replace(/^[\s\p{P}]+|[\s\p{P}]+$/gu, '') || s; // keep a lone "?" as is
}

function detectLang(text) {
  const s = String(text || '');
  if (/[ಀ-೿]/.test(s)) return 'kn';
  if (/[ऀ-ॿ]/.test(s)) return 'hi';
  const words = normalize(s).match(/[a-z]+/g) || [];
  if (words.some((w) => STRONG_SQ.has(squeeze(w)))) return 'hinglish';
  if (new Set(words.filter((w) => WEAK.has(w))).size >= 2) return 'hinglish';
  return 'en';
}

/** True when the text carries no language signal: numbers, units, emoji, "ok", "yes"... */
const isNeutral = (text) => !normalize(text)
  .replace(/(?<![a-z])(?:ok|okk|okay|k|hmm|hm|yes|no|done|thanks|thank you|thx|ty|kg|kgs|kilo|kilos|cm)(?![a-z])/g, '')
  .replace(/[^\p{L}]/gu, '');

/** Language for a reply: the message's own language, or `last` when the message has no language signal. */
const pickLang = (text, last = 'en') => (isNeutral(text) ? last || 'en' : detectLang(text));

/** Regex that matches any of the alternatives as whole words. Unicode-aware: \b does not work for Devanagari. */
const words = (alt) => new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])(?:${alt})(?![\\p{L}\\p{M}\\p{N}])`, 'u');

/** table[lang], falling back to English. */
const pick = (table, lang) => (table[lang] !== undefined ? table[lang] : table.en);

const LANG_NAME = { en: 'English', hi: 'Hindi', hinglish: 'Hinglish', kn: 'Kannada' };

module.exports = { detectLang, normalize, isNeutral, pickLang, words, pick, LANG_NAME };
