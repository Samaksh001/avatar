// Reads Hindi letters as the English spelling the item names use, so both kinds of typing find the same goods.
const DEV = { क: 'k', ख: 'kh', ग: 'g', घ: 'gh', च: 'ch', छ: 'chh', ज: 'j', झ: 'jh', ट: 't', ठ: 'th', ड: 'd', ढ: 'dh', ण: 'n', त: 't', थ: 'th', द: 'd', ध: 'dh', न: 'n', प: 'p', फ: 'f', ब: 'b', भ: 'bh', म: 'm', य: 'y', र: 'r', ल: 'l', व: 'v', श: 'sh', ष: 'sh', स: 's', ह: 'h', ड़: 'd', ढ़: 'dh', ज़: 'z', फ़: 'f', क़: 'k', ख़: 'kh', ग़: 'g' };
const DEV_V = { अ: 'a', आ: 'aa', इ: 'i', ई: 'i', उ: 'u', ऊ: 'u', ए: 'e', ऐ: 'ai', ओ: 'o', औ: 'au', ऑ: 'o', ऍ: 'e', ऋ: 'ri' };
const DEV_M = { 'ा': 'a', 'ि': 'i', 'ी': 'i', 'ु': 'u', 'ू': 'u', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॉ': 'o', 'ॅ': 'e', 'ृ': 'ri' };
// Common words shops type, first the talk, then the goods. Anything else is spelled out letter by letter.
const DEV_WORDS = { बल्ब्स: 'bulb', ट्यूब: 'tube', ट्यूबलाइट: 'tubelight', लैंप: 'lamp', झूमर: 'chandelier', लाइटें: 'light', लाईट: 'light', एलईडी: 'led', सीलिंग: 'ceiling', टेबल: 'table', एग्जॉस्ट: 'exhaust', कूलर: 'cooler', होल्डर: 'holder', प्लग: 'plug', डिब्बा: 'box', बॉक्स: 'box', पाइप: 'pipe', टेप: 'tape', घंटी: 'bell', गोल: 'gol', सफेद: 'white', सफ़ेद: 'white', काला: 'black', लाल: 'red', नीला: 'blue', पीला: 'yellow', हरा: 'green', एमसीबी: 'mcb', पंप: 'pump', मोटर: 'pump', वाल्व: 'valve', हाउस: 'house', स्विचबोर्ड: 'switch board', बोर्ड: 'board', क्या: 'kya', कितना: 'kitna', कितने: 'kitne', कितनी: 'kitni', का: 'ka', की: 'ki', के: 'ke', है: 'hai', हैं: 'hain', रेट: 'rate', दाम: 'daam', भाव: 'bhav', मिलेगा: 'milega', मिलेगी: 'milegi', मिल: 'mil', जाएगा: 'jayega', जाएगी: 'jayegi', जायेगी: 'jayegi', जायेगा: 'jayega', चाहिए: 'chahiye', चाहिये: 'chahiye', मेरा: 'mera', मेरी: 'meri', मेरे: 'mere', बाकी: 'baaki', बैलेंस: 'balance', ऑर्डर: 'order', आर्डर: 'order', कहाँ: 'kahan', कहां: 'kahan', कब: 'kab', आएगा: 'aayega', स्कीम: 'scheme', बल्ब: 'bulb', पंखा: 'fan', पंखे: 'fan', तार: 'wire', वायर: 'wire', केबल: 'wire', पैनल: 'panel', लाइट: 'light', वाट: 'watt', वॉट: 'watt', रॉड: 'rod', राड: 'rod', इमर्शन: 'immersion', गीजर: 'geyser', गीज़र: 'geyser', हीटर: 'heater', प्रेस: 'iron', इस्त्री: 'iron', स्विच: 'switch', सॉकेट: 'socket', मिक्सी: 'mixer', केतली: 'kettle', भेज: 'bhej', दो: 'do', पीस: 'pc', और: 'aur', नमस्ते: 'namaste', धन्यवाद: 'dhanyavad' };
export function latin(text) {
  return String(text || '').replace(/[ऀ-ॿ]+/g, (word) => {
    const w = word.normalize('NFC');
    if (DEV_WORDS[w]) return DEV_WORDS[w];
    let out = '';
    for (let i = 0; i < w.length; i++) {
      const ch = w[i]; const next = w[i + 1];
      if (DEV[ch]) { out += DEV[ch]; if (next && DEV[next]) out += 'a'; } 
      else if (DEV_V[ch]) out += DEV_V[ch];
      else if (DEV_M[ch]) out += DEV_M[ch];
      else if (ch === 'ं' || ch === 'ँ') out += 'n';
      else if (ch >= '०' && ch <= '९') out += ch.charCodeAt(0) - 0x966;
    }
    return out;
  });
}
