// Mock provider: canned replies built from config, used when no API key is set.
// Same interface as the other providers so the server and UI behave identically.
const { normalizePhone, leadSource, saveLead } = require('../leads');
const { money } = require('../prompt');
const { detectLang, pickLang, normalize, LANG_NAME } = require('../lang');

const PREFIX = '[mock mode – add API key] ';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Canned strings per language; missing keys fall back to English. Facts (prices, times, names) come from config as is.
const T = {
  en: {
    greet: (c) => `Hi! I'm ${c.botName}, the AI receptionist of ${c.gym.name}. I can help with plans, timings, trainers, facilities or booking a free trial. What would you like to know?`,
    plans: 'Here are our membership plans:',
    joining: 'One-time joining fee',
    tryFirst: (c) => `Want to try first? I can book a free ${c.freeTrial.duration} trial.`,
    timings: 'Opening hours:',
    trainers: 'Our trainers:',
    facilities: 'Facilities:',
    location: (c) => `We're at ${c.gym.address}. Call ${c.gym.phone} if you need directions.`,
    parking: (c) => c.parking,
    pt: (c, m) => `Personal training is ${m(c.personalTraining.price)}/${c.personalTraining.period} for ${c.personalTraining.sessions} sessions. ${c.personalTraining.description}`,
    diet: (c, m) => `Diet consult: ${m(c.dietConsult.price)} for the initial consult. ${c.dietConsult.description}`,
    error: 'Sorry, something went wrong. Please try again.',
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
    thanks: "You're welcome! Anything else - plans, timings or a free trial?",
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
    joining: 'जॉइनिंग फीस (एक बार)',
    tryFirst: (c) => `पहले आज़माना चाहें? मैं फ्री ट्रायल (${c.freeTrial.duration}) बुक कर सकता हूँ।`,
    timings: 'जिम का समय:',
    trainers: 'हमारे ट्रेनर:',
    facilities: 'जिम की सुविधाएँ:',
    location: (c) => `हमारा पता: ${c.gym.address}। रास्ता पूछने के लिए ${c.gym.phone} पर कॉल करें।`,
    parking: (c) => `पार्किंग: ${c.parking}`,
    pt: (c, m) => `पर्सनल ट्रेनिंग: ${m(c.personalTraining.price)} प्रति ${c.personalTraining.period === 'month' ? 'महीना' : c.personalTraining.period}, ${c.personalTraining.sessions} सेशन। ट्रेनर के साथ वन-ऑन-वन, आपके लक्ष्य के हिसाब से (सैंपल कीमत)।`,
    diet: (c, m) => `डाइट कंसल्ट: पहली कंसल्टेशन ${m(c.dietConsult.price)}। आपकी दिनचर्या और लक्ष्य के हिसाब से आसान मील प्लान (सैंपल कीमत)।`,
    cbAskPhone: 'ज़रूर! अपना मोबाइल नंबर भेजें, मालिक आपको वापस कॉल करेंगे।',
    cbDone: () => 'धन्यवाद! ✅ मैंने मालिक को बता दिया है - वे खुलने के समय में आपको कॉल करेंगे।',
    cancel: 'कोई बात नहीं, रद्द कर दिया। और कुछ मदद चाहिए?',
    offTopic: (c) => `माफ़ कीजिए, मैं सिर्फ़ ${c.gym.name} के बारे में मदद कर सकता हूँ - प्लान, समय, ट्रेनर, सुविधाएँ और बुकिंग। जिम के बारे में क्या जानना है?`,
    thanks: 'आपका स्वागत है! और कुछ - प्लान, समय या फ्री ट्रायल?',
    fallback: 'इसका पक्का जवाब मेरे पास नहीं है। अपना मोबाइल नंबर भेजें, मालिक वापस कॉल करेंगे - या प्लान, समय या फ्री ट्रायल के बारे में पूछें।',
    error: 'माफ़ कीजिए, कुछ गड़बड़ हो गई। कृपया फिर से कोशिश करें।',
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
    joining: 'Joining fee (ek baar)',
    tryFirst: (c) => `Pehle try karna hai? Main ${c.freeTrial.duration} ka free trial book kar sakta hoon.`,
    timings: 'Gym ki timings:',
    trainers: 'Hamare trainers:',
    facilities: 'Gym mein ye sab milega:',
    location: (c) => `Hum yahan hain: ${c.gym.address}. Raasta samajhna ho to ${c.gym.phone} pe call karo.`,
    parking: (c) => `Parking: ${c.parking}`,
    pt: (c, m) => `Personal training ${m(c.personalTraining.price)}/${c.personalTraining.period} mein ${c.personalTraining.sessions} sessions. Trainer ke saath one-on-one, aapke goal ke hisaab se (sample pricing).`,
    diet: (c, m) => `Diet consult: pehla consult ${m(c.dietConsult.price)}. Aapke routine aur goal ke hisaab se simple meal plan milega (sample pricing).`,
    cbAskPhone: 'Zaroor! Apna mobile number bhejo, owner aapko call back karenge.',
    cbDone: () => 'Thanks! ✅ Owner ko bata diya hai - wo opening hours mein aapko call karenge.',
    cancel: 'Koi baat nahi, cancel kar diya. Aur kuch help chahiye?',
    offTopic: (c) => `Sorry, main sirf ${c.gym.name} ke baare mein help kar sakta hoon - plans, timings, trainers, facilities aur booking. Gym ke baare mein kya jaanna hai?`,
    thanks: 'Koi baat nahi! Aur kuch - plans, timings ya free trial?',
    fallback: 'Iska pakka jawab mere paas nahi hai. Apna mobile number bhejo, owner call back karenge - ya plans, timings ya free trial ke baare mein poochho.',
    error: 'Sorry, kuch gadbad ho gayi. Please dobara try karo.',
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

// Matched on lang.normalize()d text (lowercase, no nukta, कहाँ = कहां). Order matters: first match wins.
const INTENTS = [
  ['offTopic', /\b(code|coding|python|javascript|java|program(ming)?|politic\w*|election|homework|essay|poem|joke|weather|movie|bitcoin|crypto|stock|maths?)\b/i],
  ['trial', /trial|trail|\bbook|demo class|free (day|class|session)|kal aana|aana hai|aa sakta|aa sakti|ट्रायल|बुक|ಟ್ರಯಲ್/i],
  ['callback', /owner|call ?back|call me|call karo|call kar do|phone karo|human|manager|talk to|speak to|real person|baat kar|malik|मालिक|बात|कॉल|ಮಾಲೀಕ/i],
  ['personalTraining', /personal|\bpt\b|one[- ]on[- ]one|पर्सनल/i],
  ['diet', /diet|nutrition|meal|khana|khaana|khane|खाना|खाने|डाइट|डायट|ಡಯಟ್/i],
  ['plans', /plan|price|pricing|fee|cost|membership|charges?|rate|monthly|quarterly|yearly|annual|kitne ka|kitne me|kitna|lagega|प्लान|फीस|कीमत|मेंबरशिप|मंथली|सालाना|कितने का|कितने में|कितना|लगेगा|ಪ್ಲಾನ್|ಶುಲ್ಕ|ಬೆಲೆ/i],
  ['timings', /timing|time|hours?|open|close|kab|samay|baje|khul|समय|टाइम|बजे|खुल|कब|ಸಮಯ/i],
  ['trainers', /trainer|coach|ट्रेनर|कोच|ಟ್ರೈನರ್/i],
  ['facilities', /facilit|equipment|amenit|locker|shower|cardio|weights|machine|suvidha|सुविधा|मशीन|लॉकर/i],
  ['parking', /park|पार्किंग/i],
  ['location', /where|location|address|located|kahan|kaha hai|kidhar|reach|direction|map|पता|कहां|लोकेशन|एड्रेस|ಎಲ್ಲಿ|ವಿಳಾಸ/i],
  ['greet', /^\s*(hi+|hello+|hey+|hola|namaste|namaskara?|pranaa?m|good (morning|afternoon|evening)|नमस्ते|नमस्कार|प्रणाम|हाय|हेलो|हैलो|ನಮಸ್ಕಾರ)(?![a-z])/i], // not \b: it ignores Devanagari/Kannada
  ['thanks', /^(thanks?|thank you|thx|ty|ok|okay|acha|accha|achha|theek hai|thik hai|shukriya|dhanyavad|dhanyawad|धन्यवाद|शुक्रिया|ठीक है|अच्छा)( (ji|bhai|sir|जी))?$/i],
];
const matchIntent = (text) => (INTENTS.find(([, re]) => re.test(text)) || ['fallback'])[0];
const CANCEL_RE = /^(cancel|stop|nevermind|never mind|rehne do|rehne de|cancel karo|mat karo|रहने दो|रद्द करो|कैंसल)$/;

function factReply(intent, c, lang) {
  const m = (n) => money(c, n);
  switch (intent) {
    case 'greet': return t(lang, 'greet')(c);
    case 'plans':
      return `${t(lang, 'plans')}\n${c.plans.map((p) => `- **${p.name}**: ${m(p.price)}`).join('\n')}\n- ${t(lang, 'joining')}: ${m(c.joiningFee)}\n\n${t(lang, 'tryFirst')(c)}`;
    case 'timings':
      return `${t(lang, 'timings')}\n${c.hours.map((h) => `- ${h.days}: ${h.open} - ${h.close}`).join('\n')}`;
    case 'trainers':
      return `${t(lang, 'trainers')}\n${c.trainers.map((tr) => `- **${tr.name}** - ${tr.speciality} (${tr.languages.join(', ')})`).join('\n')}`;
    case 'facilities':
      return `${t(lang, 'facilities')}\n${c.facilities.map((f) => `- **${f.name}**: ${f.description}`).join('\n')}`;
    case 'location': return t(lang, 'location')(c);
    case 'parking': return t(lang, 'parking')(c);
    case 'personalTraining': return t(lang, 'pt')(c, m);
    case 'diet': return t(lang, 'diet')(c, m);
    case 'offTopic': return t(lang, 'offTopic')(c);
    case 'thanks': return t(lang, 'thanks');
    default: return t(lang, 'fallback');
  }
}

/** Decide the reply text and any lead to save, advancing the per-session flow state. */
async function respond(state, message, c, sessionId, src = leadSource(null)) {
  const detected = pickLang(message, state.lang);
  // Mid-flow answers (a name, a slot like "kal 7 AM") are data, so keep the flow's language unless the script changes.
  if (!state.flow || ((detected === 'hi' || detected === 'kn') && detected !== state.lang)) state.lang = detected;
  const lang = state.lang;
  const text = normalize(message);

  if (state.flow && CANCEL_RE.test(text)) {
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

  const intent = matchIntent(text);
  if (intent === 'trial') { state.flow = 'trial'; state.step = 'name'; state.data = {}; return { text: t(lang, 'askName') }; }
  if (intent === 'callback') { state.flow = 'callback'; return { text: t(lang, 'cbAskPhone') }; }
  return { text: factReply(intent, c, lang), fallback: intent === 'fallback' };
}

/** Stateless keyword answer (no booking flow) used when the live AI fails: { intent, text }. */
function keywordReply(message, c, lang) {
  const intent = matchIntent(normalize(message));
  const text = intent === 'trial' ? t(lang, 'tryFirst')(c) : intent === 'callback' ? t(lang, 'cbAskPhone') : factReply(intent, c, lang);
  return { intent, text };
}

async function chat({ session, sessionId, message, send, signal, gym }) {
  session.mock ||= { flow: null, step: null, data: {}, lang: 'en' };
  let reply;
  try {
    reply = await respond(session.mock, message, gym, sessionId, leadSource(session));
  } catch (err) {
    console.error('[mock] failed:', err.message);
    send({ type: 'error', message: t(session.mock.lang, 'error') });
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
  if (reply.fallback) send({ type: 'fallback' }); // WhatsApp adds the quick-reply buttons
}

module.exports = { chat, respond, keywordReply, detectLang, PREFIX, MODEL: null, isTurnStart: () => true };
