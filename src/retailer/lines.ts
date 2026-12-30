
export const REASONS: Record<string, string> = {
  'High outstanding': 'बाकी रकम ज़्यादा है', 'Overdue bills': 'पुराने बिल बाकी हैं', 'Over credit limit': 'क्रेडिट लिमिट से ज़्यादा',
  'Cheque bounced': 'चेक वापस आ गया', 'Promise not kept': 'भुगतान का वादा पूरा नहीं हुआ',
  'Payment due': 'भुगतान बाकी है', 'Order held pending payment': 'भुगतान आने तक ऑर्डर रुका है',
  'Duplicate order': 'यही ऑर्डर दो बार आया', 'Shop cancelled': 'दुकान ने रद्द किया', 'Wrong shop': 'गलत दुकान के नाम पर बना', 'Made by mistake': 'गलती से बना',
  'Rates not agreed': 'रेट पर बात नहीं बनी', 'Not in stock': 'माल स्टॉक में नहीं',
  'Stock not ready': 'माल तैयार नहीं', 'No vehicle / transport': 'गाड़ी नहीं मिली', 'Party asked to wait': 'आपने रुकने को कहा', 'Payment pending': 'भुगतान बाकी', Other: 'दूसरा कारण',
};
export const hindiReason = (reason: string) => REASONS[reason.trim()] ?? REASONS[reason.trim().replace(/^[a-z]/, (c) => c.toUpperCase())] ?? reason;

const WORDS: Record<string, string> = {
  'Being packed': 'पैक हो रहा है', 'Being packed today': 'आज पैक हो रहा है', Packed: 'पैक हो गया', 'Packed, waiting for transport': 'पैक हो गया, गाड़ी का इंतज़ार',
  'On the way': 'रास्ते में', Delivered: 'पहुँच गया', Returned: 'वापस आया', Cancelled: 'रद्द', Sent: 'भेज दिया', 'Not Sent': 'अभी नहीं भेजा', 'Not sent yet': 'अभी नहीं भेजा',
  'Delivery problem': 'पहुँचाने में दिक्कत', 'Delivery Issue': 'पहुँचाने में दिक्कत', 'Delivery problem, the office is sorting it out': 'पहुँचाने में दिक्कत है, ऑफिस ठीक कर रहा है',
  'The office is sorting it out': 'ऑफिस ठीक कर रहा है', 'On payment hold': 'भुगतान के लिए रुका है',
  'Your order is on the way': 'आपका ऑर्डर रास्ते में है', 'Part of your order is on the way': 'आपके ऑर्डर का कुछ माल रास्ते में है',
  Submitted: 'ऑफिस के पास', Approved: 'मंज़ूर', 'Partially Approved': 'कुछ आइटम मंज़ूर', 'Payment Hold': 'भुगतान के लिए रुका', 'Shortage Pending': 'कुछ माल कम है', 'Sent to Dispatch': 'पैकिंग में गया', Rejected: 'रद्द', Draft: 'ड्राफ्ट',
  'Placed by Avatar': 'अवतार ने ऑर्डर दिया',
  'Received by Avatar': 'अवतार को मिल गई', 'Given to a service centre': 'सर्विस सेंटर को दी', 'Closed by the service centre': 'सर्विस सेंटर ने बंद की',
  Received: 'मिल गई', 'Being worked on': 'काम चल रहा है', 'Visit planned': 'आने का दिन तय', 'Waiting for a part': 'पार्ट का इंतज़ार',
  'Replacement being arranged': 'बदलकर दे रहे हैं', Resolved: 'ठीक हो गया', 'Not accepted': 'मंज़ूर नहीं',
  Waiting: 'इंतज़ार', Kept: 'पूरा हुआ', 'Not kept': 'पूरा नहीं हुआ', 'Date passed': 'तारीख निकल गई',
  'Pick the day the shop will pay.': 'भुगतान की तारीख चुनिए।', 'Type the amount the shop promised to pay.': 'रकम लिखिए।',
  'Just now': 'अभी', Unknown: 'पता नहीं',
  'No answer from Avatar. Check the internet and press Send again. It will not be sent twice.': 'अवतार से जवाब नहीं आया। इंटरनेट देखकर फिर Send दबाएँ। ऑर्डर दो बार नहीं जाएगा।',
  'The WhatsApp number needs 10 digits.': 'WhatsApp नंबर 10 अंकों का होना चाहिए।', 'The email looks wrong. It looks like name@gmail.com.': 'ईमेल गलत लगता है। जैसे name@gmail.com।',
  'Avatar is not answering just now. Try again in a minute.': 'अभी Avatar से जवाब नहीं आ रहा। एक मिनट बाद फिर कोशिश करें।',
  'Failed to fetch': 'इंटरनेट नहीं चल रहा।', 'Load failed': 'इंटरनेट नहीं चल रहा।', 'NetworkError when attempting to fetch resource.': 'इंटरनेट नहीं चल रहा।',
  'Please sign in again.': 'फिर से साइन इन कीजिए।', 'Something went wrong. Please try again.': 'कुछ गड़बड़ हुई। फिर कोशिश करें।', 'Please refresh and try again.': 'पेज फिर से खोलकर कोशिश करें।',
  'Login id or password is wrong.': 'लॉगिन आईडी या पासवर्ड गलत है।', 'Too many tries. Wait a few minutes and try again.': 'बहुत बार कोशिश हुई। कुछ मिनट रुककर कोशिश करें।', 'Too many questions at once. Please wait a few minutes.': 'एक साथ बहुत सवाल हो गए। कुछ मिनट रुकिए।', 'This login has no shop.': 'इस लॉगिन के साथ कोई दुकान नहीं है।',
  'Write a message.': 'मैसेज लिखिए।', 'Add at least one item.': 'कम से कम एक आइटम जोड़िए।', 'Which item?': 'कौन सा आइटम?', 'Amount and date are needed.': 'रकम और तारीख भरिए।', 'Bills unavailable.': 'बिल अभी नहीं खुल रहे।', 'Not found.': 'नहीं मिला।',
  'Please tick that you agree to share these details with Avatar.': 'जानकारी देने की सहमति पर टिक कीजिए।', 'Photos must be JPEG, PNG or WebP.': 'फ़ोटो JPEG, PNG या WebP होनी चाहिए।', 'Each photo must be under 6 MB.': 'हर फ़ोटो 6 MB से छोटी होनी चाहिए।', 'Unknown kind of file.': 'यह फ़ाइल नहीं चलेगी।',
  'Pick our product from the list, or leave it empty.': 'हमारा प्रोडक्ट लिस्ट से चुनिए, या खाली छोड़िए।', 'We have not asked for the product on this report.': 'इसमें हमने प्रोडक्ट नहीं मँगाया है।', 'Choose cheaper price or better quality.': 'सस्ता रेट या बेहतर क्वालिटी, एक चुनिए।',
  'Loyalty is not set up yet.': 'लॉयल्टी अभी चालू नहीं है।', 'Loyalty is not running.': 'लॉयल्टी अभी चालू नहीं है।',
  Cash: 'नकद', Bank: 'बैंक', UPI: 'UPI', 'at our office': 'हमारे ऑफिस में',
};

const SENTENCES: [RegExp, string][] = [
  [/^Your order (\S+) is on payment hold: (.+)\. Please pay (₹[\d,]+) to release it\.$/s, 'आपका ऑर्डर {1} भुगतान के लिए रुका है: {2!}। {3} दीजिए, फिर ऑर्डर चलेगा।'],
  [/^Your orders are on payment hold: (.+)\. Please pay (₹[\d,]+) to release it\.$/s, 'आपके ऑर्डर भुगतान के लिए रुके हैं: {1!}। {2} दीजिए, फिर ऑर्डर चलेंगे।'],
  [/^Your order (\S+) is on payment hold: (.+)\. Please call us to release it\.$/s, 'आपका ऑर्डर {1} भुगतान के लिए रुका है: {2!}। हमें फ़ोन कीजिए।'],
  [/^Your orders are on payment hold: (.+)\. Please call us to release it\.$/s, 'आपके ऑर्डर भुगतान के लिए रुके हैं: {1!}। हमें फ़ोन कीजिए।'],
  [/^(\d+) items? · (₹[\d,.]*\d(?: \+ GST)?)\. Avatar has confirmed it and will bill and send it\.$/, '{1} आइटम · {2}। अवतार ने पक्का कर दिया, अब बिल बनाकर भेजेगा।'],
  [/^(\d+) items? · (₹[\d,.]*\d(?: \+ GST)?)\. It is on its way\. See Orders > Updates for the transport\.$/, '{1} आइटम · {2}। रास्ते में है। ट्रांसपोर्ट की जानकारी ऑर्डर > अपडेट में है।'],
  [/^(\d+) items? · (₹[\d,.]*\d(?: \+ GST)?)\. The office is sorting it out\.(.*)$/s, '{1} आइटम · {2}। ऑफिस ठीक कर रहा है।{3}'],
  [/^(\d+) items? · (₹[\d,.]*\d(?: \+ GST)?)(?: · (Placed by .+?))\. Avatar will check and confirm it\.$/, '{1} आइटम · {2} · {3*}। अवतार देखकर पक्का करेगा।'],
  [/^(\d+) items? · (₹[\d,.]*\d(?: \+ GST)?)\. Avatar will check and confirm it\.$/, '{1} आइटम · {2}। अवतार देखकर पक्का करेगा।'],
  [/^([\d.]+) of ([\d.]+) pieces · (₹[\d,.]*\d(?: \+ GST)?)\. Avatar has confirmed only this part and will bill and send it\.$/, '{2} में से {1} पीस · {3}। अवतार ने इतना ही पक्का किया है, अब बिल बनाकर भेजेगा।'],
  [/^This order is about (₹[\d,]+) with GST and your credit left is (₹[\d,]+)\. You can still send it; the office may ask for a payment first\.$/, 'यह ऑर्डर GST के साथ लगभग {1} का है और आपका बचा क्रेडिट {2} है। फिर भी भेज सकते हैं; ऑफिस पहले भुगतान माँग सकता है।'],
  [/^([\d,.]+) of (.+) is a very large quantity\. Please check it before sending\.$/s, '{2}: {1} बहुत बड़ी मात्रा है। भेजने से पहले एक बार देख लीजिए।'],
  [/^(\d+) items? · (₹[\d,.]*\d(?: \+ GST)?)\.$/, '{1} आइटम · {2}।'],
  [/^Avatar cancelled this order\. Chat with Avatar to know more\.$/, 'अवतार ने यह ऑर्डर रद्द किया। ज़्यादा जानने के लिए अवतार से बात करें।'],
];

const RULES: [RegExp, string][] = [
  [/^Placed by your salesman (.+)$/, 'आपके सेल्समैन {1} ने ऑर्डर दिया'],
  [/^Placed by Avatar for salesman (.+)$/, 'सेल्समैन {1} के लिए अवतार ने ऑर्डर दिया'],
  [/^Placed by (.+)$/, '{1} ने ऑर्डर दिया'],
  [/^Part sent: (.+ (?:of|sent).* (?:short|to come))$/, 'कुछ माल भेजा: {1*}'],
  [/^Delivered: (.+ (?:of|sent).* (?:short|to come))$/, 'पहुँच गया: {1*}'],
  [/^(\S+) of (.+), (.+) short$/, '{2} में से {1}, {3} कम'],
  [/^(\S+) of (.+), (.+) to come$/, '{2} में से {1}, {3} आने बाकी'],
  [/^(.+) sent, (.+) short$/, '{1} भेजा, {2} कम'],
  [/^(.+) sent, (.+) to come$/, '{1} भेजा, {2} आने बाकी'],
  [/^([\d.,]+(?: \S+)?(?: \+ [\d.,]+(?: \S+)?)*) short$/, '{1} कम'],
  [/^Still to come: (.+)$/, 'आना बाकी: {1}'],
  [/^Order (\S+) received$/, 'ऑर्डर {1} मिल गया'],
  [/^Order (\S+): part confirmed$/, 'ऑर्डर {1}: कुछ माल पक्का हुआ'],
  [/^Order (\S+) confirmed$/, 'ऑर्डर {1} पक्का हुआ'],
  [/^Order (\S+) (?:dispatched|sent)$/, 'ऑर्डर {1} भेज दिया'],
  [/^Order (\S+) delivered$/, 'ऑर्डर {1} पहुँच गया'],
  [/^Order (\S+) cancelled$/, 'ऑर्डर {1} रद्द हुआ'],
  [/^Order (\S+): delivery problem$/, 'ऑर्डर {1}: पहुँचाने में दिक्कत'],
  [/^Billed: (.+)$/, 'बिल बना: {1}'],
  [/^Delivery problem: (.+)$/, 'पहुँचाने में दिक्कत: {1}'],
  [/^Delivered in part: (.+)$/, 'कुछ माल पहुँचा: {1}'],
  [/^Delivered: (.+)$/, 'पहुँच गया: {1}'],
  [/^Part sent: (.+)$/, 'कुछ माल भेजा: {1}'],
  [/^Dispatched: (.+)$/, 'भेज दिया: {1}'],
  [/^Payment received: (.+)$/, 'भुगतान मिला: {1}'],
  [/^Receipt (\S+)$/, 'रसीद {1}'],
  [/^(\d+) items?$/, '{1} आइटम'],
  [/^by (.+)$/, 'ट्रांसपोर्ट {1}'],
  [/^vehicle (.+)$/, 'गाड़ी {1}'],
  [/^Complaint (\S+): (.+)$/, 'शिकायत {1}: {2*}'],
  [/^Complaint (\S+) resolved$/, 'शिकायत {1} ठीक हो गई'],
  [/^Complaint (\S+) not accepted$/, 'शिकायत {1} मंज़ूर नहीं हुई'],
  [/^Replacement (\S+): (.+)$/, 'बदली {1}: {2*}'],
  [/^Given to (.+)$/, '{1} को दी'],
  [/^(\d+)m ago$/, '{1} मिनट पहले'],
  [/^(\d+)h ago$/, '{1} घंटे पहले'],
  [/^(\d+)d ago$/, '{1} दिन पहले'],
  [/^(?:.+: t|T)he (?:Tally )?books are (?:still )?loading.* Try again in a (?:minute|few minutes)\.$/, 'खाता अभी खुल रहा है। कुछ मिनट बाद कोशिश करें।'],
  [/^Something went wrong \((.+)\)\.$/, 'कुछ गड़बड़ हुई ({1})।'],
  [/^You already asked for a (.+); it is (?:requested|hold)\.$/, '{1} पहले ही माँग चुके हैं।'],
  [/^You already asked for a (.+); it is (?:approved|issued)\.$/, '{1} मंज़ूर हो चुका है, आ रहा है।'],
  [/^Up to (\d+) photos\.$/, '{1} फ़ोटो तक।'],
  [/^Up to (\d+) videos\.$/, '{1} वीडियो तक।'],
  [/^The file is too big \(up to (\d+) MB\)\.$/, 'फ़ाइल बहुत बड़ी है ({1} MB तक)।'],
  [/^Only Avatar products can be ordered here\. Remove: (.+) and more\.$/, 'यहाँ सिर्फ़ अवतार के प्रोडक्ट मँगा सकते हैं। ये और ऐसे बाकी हटाइए: {1}'],
  [/^Only Avatar products can be ordered here\. Remove: (.+)\.$/, 'यहाँ सिर्फ़ अवतार के प्रोडक्ट मँगा सकते हैं। ये हटाइए: {1}'],
  [/^Part paid \((.+)\)$/, 'कुछ दिया ({1})'],
  [/^(.+) has already gone\. Pick today or a later day\.$/, '{1} निकल चुकी है। आज या आगे की तारीख चुनिए।'],
  [/^(₹[\d,]+) is more than you owe \((₹[\d,]+)\)\. Check the amount, or write why and save again\.$/, '{1} आपके बाकी ({2}) से ज़्यादा है। रकम देखिए, या कारण लिखकर फिर भेजिए।'],
  [/^with (.+)$/, '{1} के पास'],
  [/^at (.+)$/, '{1} में'],
];

const ownWord = (text: string) => WORDS[text] ?? WORDS[text.charAt(0).toUpperCase() + text.slice(1)];
function piece(text: string, rules = RULES): string | null {
  const word = ownWord(text);
  if (word) return word;
  for (const [re, hi] of rules) {
    const m = text.match(re);
    if (m) {
      return hi.replace(/\{(\d)([*!]?)\}/g, (_, i, how) => {
        const part = m[Number(i)];
        return how === '!' ? hindiReason(part) : how === '*' ? piece(part) ?? part : part;
      });
    }
  }
  return null;
}

export function hindiLine(text: string): string {
  if (!text) return text;
  const why = text.match(/^(?:(.*?) · )?Reason: (.+)$/s);
  if (why) return [why[1] && hindiLine(why[1]), `कारण: ${hindiReason(why[2])}`].filter(Boolean).join(' · ');
  const held = text.match(/^Not sent yet · (.+)$/s);
  if (held) return `${WORDS['Not sent yet']} · ${hindiReason(held[1])}`;
  return piece(text, SENTENCES) ?? text.split(' · ').map((x) => piece(x) ?? x).join(' · ');
}
