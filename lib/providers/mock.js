// Mock provider: canned replies built from config, used when no API key is set.
// Same interface as the other providers so the server and UI behave identically.
const { normalizePhone, leadSource, saveLead } = require('../leads');
const { money } = require('../prompt');

const PREFIX = '[mock mode – add API key] ';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const HINGLISH = /\b(kya|hai|hain|kitna|kitne|kitni|mujhe|muje|chahiye|karna|karni|krna|batao|bataiye|kaise|kab|kahan|aap|aapka|apka|mera|meri|nahi|nahin|haan|ji|subah|shaam|paise|namaste|bhai|yaar|hoga|milega|wala|wali)\b/i;

function detectLang(text) {
  if (/[ಀ-೿]/.test(text)) return 'kn';
  if (/[ऀ-ॿ]/.test(text)) return 'hi';
  if (HINGLISH.test(text)) return 'hinglish';
  return 'en';
}

const LANG_NAME = { en: 'English', hi: 'Hindi', hinglish: 'Hinglish', kn: 'Kannada' };

// Canned strings per language; missing keys fall back to English.
const T = {
  en: {
    greet: (c) => `Hi! I'm ${c.botName}, the AI receptionist of ${c.gym.name}. I can help with plans, timings, trainers, facilities or booking a free trial. What would you like to know?`,
    plans: 'Here are our membership plans:',
    askName: "Great, let's book your free trial! What's your name?",
    askPhone: (n) => `Thanks ${n}! What's your 10-digit mobile number?`,
    badPhone: "Hmm, that doesn't look like a valid Indian mobile number. Please share a 10-digit number starting with 6-9.",
    askSlot: (c) => `Got it. When would you like to come? Trial slots:\n${slotLines(c)}`,
    askGoal: "Perfect. What's your main fitness goal? (e.g. weight loss, muscle gain, general fitness)",
    trialDone: (c, l) => `Done! ✅ Your free trial request is saved:\n- Name: ${l.name}\n- Phone: ${l.phone}\n- Slot: ${l.preferredSlot}\n- Goal: ${l.goal}\n\nPlease bring: ${c.freeTrial.bring.join(', ')}. The gym will confirm on your number.`,
    cbAskPhone: 'Sure! Please share your mobile number and the owner will call you back.',
    cbDone: (c) => `Thanks! ✅ ${c.escalationText}`,
    cancel: 'No problem, cancelled. Anything else I can help with?',
    offTopic: (c) => `Sorry, I can only help with questions about ${c.gym.name} - plans, timings, trainers, facilities and bookings. What would you like to know about the gym?`,
    fallback: "I'm not sure about that one. Share your mobile number and the owner will call you back - or ask me about plans, timings or a free trial.",
  },
  hi: {
    greet: (c) => `नमस्ते! मैं ${c.botName} हूँ, ${c.gym.name} का AI रिसेप्शनिस्ट। प्लान, टाइमिंग, ट्रेनर या फ्री ट्रायल बुकिंग - बताइए, कैसे मदद करूँ?`,
    plans: 'हमारे मेंबरशिप प्लान:',
    askName: 'बढ़िया, चलिए आपका फ्री ट्रायल बुक करते हैं! आपका नाम क्या है?',
    askPhone: (n) => `धन्यवाद ${n}! आपका 10 अंकों का मोबाइल नंबर बताइए।`,
    badPhone: 'यह नंबर सही नहीं लग रहा। कृपया 6-9 से शुरू होने वाला 10 अंकों का नंबर दें।',
    askSlot: (c) => `ठीक है। आप कब आना चाहेंगे? ट्रायल स्लॉट:\n${slotLines(c)}`,
    askGoal: 'आपका फिटनेस लक्ष्य क्या है? (जैसे वज़न कम करना, मसल बनाना)',
    trialDone: (c, l) => `हो गया! ✅ आपका फ्री ट्रायल अनुरोध सेव हो गया:\n- नाम: ${l.name}\n- फ़ोन: ${l.phone}\n- स्लॉट: ${l.preferredSlot}\n- लक्ष्य: ${l.goal}\n\nसाथ लाएँ: फोटो ID, स्पोर्ट्स शूज़, तौलिया।`,
  },
  hinglish: {
    greet: (c) => `Namaste! Main ${c.botName} hoon, ${c.gym.name} ka AI receptionist. Plans, timings, trainers ya free trial booking - bataiye kya help chahiye?`,
    plans: 'Ye rahe hamare membership plans:',
    askName: 'Badhiya, chaliye aapka free trial book karte hain! Aapka naam kya hai?',
    askPhone: (n) => `Thanks ${n}! Apna 10-digit mobile number bataiye.`,
    badPhone: 'Ye number sahi nahi lag raha. 6-9 se shuru hone wala 10-digit number dijiye.',
    askSlot: (c) => `Theek hai. Aap kab aana chahenge? Trial slots:\n${slotLines(c)}`,
    askGoal: 'Aapka fitness goal kya hai? (jaise weight loss, muscle gain)',
    trialDone: (c, l) => `Ho gaya! ✅ Aapka free trial request save ho gaya:\n- Naam: ${l.name}\n- Phone: ${l.phone}\n- Slot: ${l.preferredSlot}\n- Goal: ${l.goal}\n\nSaath laayein: ${c.freeTrial.bring.join(', ')}.`,
  },
  kn: {
    greet: (c) => `ನಮಸ್ಕಾರ! ನಾನು ${c.botName}, ${c.gym.name} ನ AI ರಿಸೆಪ್ಷನಿಸ್ಟ್. ಪ್ಲಾನ್‌ಗಳು, ಸಮಯ, ಟ್ರೈನರ್‌ಗಳು ಅಥವಾ ಉಚಿತ ಟ್ರಯಲ್ ಬುಕಿಂಗ್ - ಹೇಗೆ ಸಹಾಯ ಮಾಡಲಿ?`,
    plans: 'ನಮ್ಮ ಸದಸ್ಯತ್ವ ಪ್ಲಾನ್‌ಗಳು:',
    askName: 'ಸರಿ, ನಿಮ್ಮ ಉಚಿತ ಟ್ರಯಲ್ ಬುಕ್ ಮಾಡೋಣ! ನಿಮ್ಮ ಹೆಸರು ಏನು?',
    askPhone: (n) => `ಧನ್ಯವಾದ ${n}! ನಿಮ್ಮ 10 ಅಂಕಿಯ ಮೊಬೈಲ್ ನಂಬರ್ ಹೇಳಿ.`,
    badPhone: 'ಈ ನಂಬರ್ ಸರಿಯಿಲ್ಲ ಅನಿಸುತ್ತದೆ. 6-9 ರಿಂದ ಶುರುವಾಗುವ 10 ಅಂಕಿಯ ನಂಬರ್ ಕೊಡಿ.',
    askSlot: (c) => `ಸರಿ. ಯಾವಾಗ ಬರಲು ಇಷ್ಟಪಡುತ್ತೀರಿ? ಟ್ರಯಲ್ ಸ್ಲಾಟ್‌ಗಳು:\n${slotLines(c)}`,
    askGoal: 'ನಿಮ್ಮ ಫಿಟ್ನೆಸ್ ಗುರಿ ಏನು? (ಉದಾ: ತೂಕ ಇಳಿಕೆ, ಮಸಲ್ ಗೇನ್)',
    trialDone: (c, l) => `ಆಯ್ತು! ✅ ನಿಮ್ಮ ಉಚಿತ ಟ್ರಯಲ್ ವಿನಂತಿ ಉಳಿಸಲಾಗಿದೆ:\n- ಹೆಸರು: ${l.name}\n- ಫೋನ್: ${l.phone}\n- ಸ್ಲಾಟ್: ${l.preferredSlot}\n- ಗುರಿ: ${l.goal}\n\nತನ್ನಿ: ಫೋಟೋ ID, ಸ್ಪೋರ್ಟ್ಸ್ ಶೂಸ್, ಟವೆಲ್.`,
  },
};

const t = (lang, key) => (T[lang] && T[lang][key]) || T.en[key];
const slotLines = (c) => c.trialSlots.map((s) => `- ${s.days}: ${s.windows.join(', ')}`).join('\n');

const INTENTS = [
  ['offTopic', /\b(code|coding|python|javascript|java|program(ming)?|politic\w*|election|homework|essay|poem|joke|weather|movie|bitcoin|crypto|stock|maths?)\b/i],
  ['trial', /trial|trail|\bbook|demo class|free (day|class|session)|ट्रायल|ಟ್ರಯಲ್/i],
  ['callback', /owner|call ?back|call me|human|manager|talk to|speak to|real person|baat kar|मालिक|बात|ಮಾಲೀಕ/i],
  ['personalTraining', /personal|\bpt\b|one[- ]on[- ]one/i],
  ['diet', /diet|nutrition|meal|डाइट|ಡಯಟ್/i],
  ['plans', /plan|price|pricing|fee|cost|membership|charges?|rate|kitna|प्लान|फीस|कीमत|ಪ್ಲಾನ್|ಶುಲ್ಕ|ಬೆಲೆ/i],
  ['timings', /timing|time|hours?|open|close|kab|samay|समय|टाइम|ಸಮಯ/i],
  ['trainers', /trainer|coach|ट्रेनर|ಟ್ರೈನರ್/i],
  ['facilities', /facilit|equipment|amenit|locker|shower|cardio|weights|machine/i],
  ['parking', /park/i],
  ['location', /where|location|address|located|kahan|reach|direction|map|पता|कहाँ|ಎಲ್ಲಿ|ವಿಳಾಸ/i],
  ['greet', /^\s*(hi+|hello|hey|hola|namaste|namaskara?|good (morning|afternoon|evening)|नमस्ते|नमस्कार|ನಮಸ್ಕಾರ)(?![a-z])/i], // not \b: it ignores Devanagari/Kannada
];

function factReply(intent, c, lang) {
  const m = (n) => money(c, n);
  switch (intent) {
    case 'greet': return t(lang, 'greet')(c);
    case 'plans':
      return `${t(lang, 'plans')}\n${c.plans.map((p) => `- **${p.name}**: ${m(p.price)}`).join('\n')}\n- One-time joining fee: ${m(c.joiningFee)}\n\nWant to try first? I can book a free ${c.freeTrial.duration} trial.`;
    case 'timings':
      return `Opening hours:\n${c.hours.map((h) => `- ${h.days}: ${h.open} - ${h.close}`).join('\n')}`;
    case 'trainers':
      return `Our trainers:\n${c.trainers.map((tr) => `- **${tr.name}** - ${tr.speciality} (${tr.languages.join(', ')})`).join('\n')}`;
    case 'facilities':
      return `Facilities:\n${c.facilities.map((f) => `- **${f.name}**: ${f.description}`).join('\n')}`;
    case 'location': return `We're at ${c.gym.address}. Call ${c.gym.phone} if you need directions.`;
    case 'parking': return c.parking;
    case 'personalTraining': {
      const pt = c.personalTraining;
      return `Personal training is ${m(pt.price)}/${pt.period} for ${pt.sessions} sessions. ${pt.description}`;
    }
    case 'diet': return `Diet consult: ${m(c.dietConsult.price)} for the initial consult. ${c.dietConsult.description}`;
    case 'offTopic': return t(lang, 'offTopic')(c);
    default: return t(lang, 'fallback');
  }
}

/** Decide the reply text and any lead to save, advancing the per-session flow state. */
async function respond(state, message, c, sessionId, src = leadSource(null)) {
  const detected = detectLang(message);
  // Mid-flow answers (a name, a number) carry no language signal, so keep the last one.
  if (detected !== 'en' || !state.flow) state.lang = detected;
  const lang = state.lang;

  if (state.flow && /^\s*(cancel|stop|nevermind|never mind|rehne do)\s*$/i.test(message)) {
    state.flow = null;
    return { text: t(lang, 'cancel') };
  }

  if (state.flow === 'trial') {
    const d = state.data;
    if (state.step === 'name') { d.name = message.trim().slice(0, 80); state.step = 'phone'; return { text: t(lang, 'askPhone')(d.name) }; }
    if (state.step === 'phone') {
      const phone = normalizePhone(message);
      if (!phone) return { text: t(lang, 'badPhone') };
      d.phone = phone; state.step = 'slot'; return { text: t(lang, 'askSlot')(c) };
    }
    if (state.step === 'slot') { d.preferredSlot = message.trim(); state.step = 'goal'; return { text: t(lang, 'askGoal') }; }
    if (state.step === 'goal') {
      state.flow = null;
      const lead = await saveLead({ type: 'trial', ...d, goal: message.trim(), language: LANG_NAME[lang], sessionId, ...src });
      return { text: t(lang, 'trialDone')(c, lead), lead };
    }
  }

  if (state.flow === 'callback') {
    const phone = normalizePhone(message);
    if (!phone) return { text: t(lang, 'badPhone') };
    state.flow = null;
    const lead = await saveLead({ type: 'callback', phone, language: LANG_NAME[lang], sessionId, ...src });
    return { text: t(lang, 'cbDone')(c), lead };
  }

  const intent = (INTENTS.find(([, re]) => re.test(message)) || ['fallback'])[0];
  if (intent === 'trial') { state.flow = 'trial'; state.step = 'name'; state.data = {}; return { text: t(lang, 'askName') }; }
  if (intent === 'callback') { state.flow = 'callback'; return { text: t(lang, 'cbAskPhone') }; }
  return { text: factReply(intent, c, lang) };
}

async function chat({ session, sessionId, message, send, signal, gym }) {
  session.mock ||= { flow: null, step: null, data: {}, lang: 'en' };
  let reply;
  try {
    reply = await respond(session.mock, message, gym, sessionId, leadSource(session));
  } catch (err) {
    console.error('[mock] failed:', err.message);
    send({ type: 'error', message: 'Sorry, something went wrong. Please try again.' });
    return;
  }
  // Stream word by word so the UI behaves like live mode.
  const chunks = (PREFIX + reply.text).match(/\S+\s*/g) || [];
  for (const chunk of chunks) {
    if (signal.aborted) return;
    send({ type: 'text', text: chunk });
    await sleep(25);
  }
  if (reply.lead) send({ type: 'lead', lead: reply.lead });
}

module.exports = { chat, detectLang, PREFIX, MODEL: null, isTurnStart: () => true };
