import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { UiWords, type Say } from '../mobile/ui';
import { hindiLine, hindiReason } from './lines';
import { useWord } from '../app/company';

export type Lang = 'en' | 'hi';
const KEY = 'avatar.retailer.lang';

const HI: Record<string, string> = {
  Home: 'होम', Shop: 'खरीदें', Ask: 'पूछें', Orders: 'ऑर्डर', Account: 'खाता', Learn: 'सीखें',
  'Complaints & warranty': 'शिकायत और वारंटी', 'Ask Avatar': 'अवतार से पूछें', 'My shop': 'मेरी दुकान',
  'Chat with Avatar': 'अवतार से बात करें', 'Boards & display': 'बोर्ड और डिस्प्ले', 'Better elsewhere?': 'कहीं और बेहतर?',
  'Loading…': 'लोड हो रहा है…', 'Avatar for Retailers': 'रिटेलर के लिए अवतार',
  '{n} item': '{n} आइटम', '{n} items': '{n} आइटम', '{n} pcs': '{n} पीस', 'See your cart': 'अपनी कार्ट देखें', 'View cart →': 'कार्ट देखें →',
  'Good morning': 'सुप्रभात', 'Good afternoon': 'नमस्ते', 'Good evening': 'शुभ संध्या',
  'You owe': 'आपका बाकी', 'In your favour': 'आपके पक्ष में', 'All clear': 'कुछ बाकी नहीं', 'Credit left': 'बची क्रेडिट',
  '{p}% of {limit} used': '{limit} में से {p}% इस्तेमाल', 'Last bill {d}': 'आखिरी बिल {d}', 'Updated {t}': 'अपडेट {t}',
  'Pay / promise': 'भुगतान / वादा', Statement: 'खाता विवरण', Pay: 'भुगतान', Open: 'खोलें',
  'Shop by category': 'कैटेगरी से खरीदें', 'See all': 'सब देखें', 'Order again': 'फिर से ऑर्डर करें',
  'What you buy most, at your price': 'जो आप सबसे ज़्यादा लेते हैं, आपके रेट पर', 'Added ✓': 'जोड़ दिया ✓', 'Add all {n}': 'सभी {n} जोड़ें',
  'New for your shop': 'आपकी दुकान के लिए नया', "Avatar lines you don't keep yet": 'अवतार के आइटम जो आप अभी नहीं रखते',
  'Avatar is checking it': 'अवतार जाँच रहा है', 'Confirmed, being packed': 'पक्का, पैक हो रहा है', 'On the way to you': 'आपके पास आ रहा है', Delivered: 'पहुँच गया',
  'Order {n}': 'ऑर्डर {n}', 'Schemes for you': 'आपके लिए स्कीम', Scheme: 'स्कीम', 'Till {d}': '{d} तक',
  'Loyalty / Points': 'लॉयल्टी / पॉइंट्स', 'Scan & earn · Wallet · Warranty check': 'स्कैन करें, कमाएँ · वॉलेट · वारंटी जाँच', 'Opening…': 'खुल रहा है…', 'Open →': 'खोलें →',
  Points: 'पॉइंट्स', 'earn points': 'पॉइंट कमाएँ', Chat: 'बात करें', 'with us': 'हमसे', Complaint: 'शिकायत', '& warranty': 'और वारंटी',
  Boards: 'बोर्ड', 'for shop': 'दुकान के लिए', products: 'प्रोडक्ट',
  'Seen something cheaper or better?': 'कहीं सस्ता या बेहतर देखा?', 'Show us the bill or the product. We match the price or fix it.': 'बिल या प्रोडक्ट दिखाइए। हम रेट मिलाएँगे या ठीक करेंगे।',
  'items still coming': 'आइटम अभी आने बाकी', 'from bills that went out short': 'उन बिलों से जिनमें माल कम गया',
  'Could not load your orders and schemes': 'आपके ऑर्डर और स्कीम नहीं खुले', 'Could not load your account': 'आपका खाता नहीं खुला',
  Offer: 'ऑफर', New: 'नया', Featured: 'खास', 'See prices →': 'रेट देखें →',
  'Search Avatar products': 'अवतार प्रोडक्ट खोजें', 'How to choose and use': 'कैसे चुनें और इस्तेमाल करें', 'Add to cart': 'कार्ट में डालें', 'Go to cart ({n})': 'कार्ट पर जाएँ ({n})',
  'Search Avatar: name, code, watt…': 'अवतार में खोजें: नाम, कोड, वॉट…', 'Not in your price list yet': 'अभी आपकी रेट लिस्ट में नहीं', 'Ask Avatar to add it for you.': 'अवतार से जोड़ने को कहें।',
  'No match': 'कुछ नहीं मिला', 'Your price': 'आपका रेट', 'Price on the bill': 'रेट बिल पर',
  Cart: 'कार्ट', Updates: 'अपडेट', Short: 'कम आया', 'Your cart is empty': 'आपकी कार्ट खाली है',
  'Place order': 'ऑर्डर भेजें', 'Placing…': 'भेज रहे हैं…', 'Clear cart': 'कार्ट खाली करें', Remove: 'हटाएँ', 'Remove {n}': '{n} हटाएँ',
  'Note for Avatar (optional)': 'अवतार के लिए नोट (अगर चाहें)', 'Order on WhatsApp': 'व्हाट्सऐप पर ऑर्डर', 'Send on WhatsApp too': 'व्हाट्सऐप पर भी भेजें',
  'Under review': 'जाँच में', Confirmed: 'पक्का', Dispatched: 'भेज दिया', Cancelled: 'रद्द', Draft: 'ड्राफ्ट',
  'Order these again': 'ये फिर से ऑर्डर करें', 'You placed this order': 'यह ऑर्डर आपने दिया', 'Why it was cancelled': 'क्यों रद्द हुआ',
  'Ask Avatar about it': 'अवतार से पूछें', 'No orders yet': 'अभी कोई ऑर्डर नहीं', 'Total': 'कुल',
  Bills: 'बिल', Payments: 'भुगतान', 'Not paid': 'बाकी', Paid: 'चुका दिया', '{a} still due': '{a} बाकी',
  'Bill amount': 'बिल की रकम', 'Items total': 'आइटम का जोड़', 'GST and round-off': 'GST और राउंड-ऑफ', Amount: 'रकम', 'Get the bill (PDF)': 'बिल (PDF) लें',
  'Pay Avatar': 'अवतार को भुगतान करें', 'Pay by UPI': 'UPI से भुगतान करें', 'Bank transfer': 'बैंक ट्रांसफर', Copy: 'कॉपी', 'Copied ✓': 'कॉपी हो गया ✓',
  'Confirm your balance': 'अपना बैलेंस पक्का करें', 'Is your balance right?': 'क्या आपका बैलेंस सही है?', 'You have to pay': 'आपको देना है', 'Avatar has to pay you': 'अवतार को आपको देना है', 'Nothing is due': 'कुछ बाकी नहीं',
  'as on {d}': '{d} तक', 'Yes, it is right': 'हाँ, सही है', 'No, it is different': 'नहीं, अलग है', 'Balance in your books (₹)': 'आपकी बही में बैलेंस (₹)',
  'I have to pay': 'मुझे देना है', 'Avatar has to pay me': 'अवतार को मुझे देना है', 'What is different? (optional)': 'क्या अलग है? (अगर चाहें)', 'For example: a payment is missing': 'जैसे: एक भुगतान नहीं दिख रहा',
  'You are the': 'आप हैं', Owner: 'मालिक', Partner: 'पार्टनर', Manager: 'मैनेजर', Accountant: 'अकाउंटेंट',
  'Draft terms — pending formal legal review.': 'शर्तें अभी ड्राफ्ट हैं — कानूनी जाँच बाकी है।',
  'I can answer for this shop, and I agree to the terms.': 'मैं इस दुकान की ओर से जवाब दे सकता/सकती हूँ, और शर्तें मानता/मानती हूँ।', 'Read the terms': 'शर्तें पढ़ें', 'Hide the terms': 'शर्तें छिपाएँ',
  'Confirm balance': 'बैलेंस पक्का करें', 'Tell Avatar': 'अवतार को बताएँ', 'Your name': 'आपका नाम',
  'Thank you. Avatar has your confirmation.': 'धन्यवाद। आपकी पुष्टि अवतार को मिल गई।', 'Thank you. Avatar will check and call you.': 'धन्यवाद। अवतार जाँच करके आपको फ़ोन करेगा।',
  'You confirmed this balance today.': 'आपने यह बैलेंस आज पक्का किया।', 'You told Avatar this is different. The office will call you.': 'आपने बताया कि यह अलग है। ऑफ़िस आपको फ़ोन करेगा।',
  'Your balance has just changed. Please look at the new amount and answer again.': 'आपका बैलेंस अभी बदला है। नई रकम देखकर फिर जवाब दें।',
  'Pay online': 'ऑनलाइन भुगतान', 'UPI, card or netbanking, on Razorpay’s secure page.': 'UPI, कार्ड या नेटबैंकिंग से, Razorpay के सुरक्षित पेज पर।',
  'TEST only. No real money moves, and your balance does not change.': 'सिर्फ़ टेस्ट। असली पैसा नहीं कटेगा और बाकी नहीं बदलेगा।',
  'Pay {a} online': '{a} ऑनलाइन दें', 'Open the payment page · {a}': 'भुगतान पेज खोलें · {a}', 'Getting the payment page…': 'भुगतान पेज बन रहा है…',
  'Come back here after paying. This page checks by itself.': 'भुगतान के बाद यहीं लौटें। यह पेज खुद जाँच लेगा।', 'I have paid, check now': 'दे दिया, अभी जाँचें', 'Checking…': 'जाँच रहे हैं…', 'Not paid yet.': 'अभी भुगतान नहीं आया।',
  'Change the amount': 'रकम बदलें', 'Paid {a} online': '{a} ऑनलाइन मिला', 'Do not pay this again. Your balance changes after the office enters it in the books.': 'यह दोबारा मत दीजिए। ऑफिस के चढ़ाने के बाद आपका बाकी बदलेगा।',
  'You already paid {a} online, and the office has not entered it yet. Pay again only if this is for something else.': 'आप {a} ऑनलाइन दे चुके हैं, ऑफिस ने अभी चढ़ाया नहीं है। किसी और चीज़ के लिए हो तभी दोबारा दें।',
  'Online payments': 'ऑनलाइन भुगतान', 'Entered in the books': 'किताब में चढ़ गया', 'Waiting for the office to enter it': 'ऑफिस के चढ़ाने का इंतज़ार', 'This is more than you owe ({a}). The rest stays as advance.': 'यह आपके बाकी ({a}) से ज़्यादा है। बचा हुआ एडवांस रहेगा।',
  'Pay another amount': 'दूसरी रकम दें', 'No internet. Try again when it is back.': 'इंटरनेट नहीं है। आने पर फिर कोशिश करें।',
  'Not paid, link closed': 'भुगतान नहीं हुआ, लिंक बंद', 'One online payment can be at most {m}.': 'एक ऑनलाइन भुगतान ज़्यादा से ज़्यादा {m} का।',
  'Amount to pay': 'भुगतान की रकम', 'Scan this QR in any UPI app': 'किसी भी UPI ऐप से यह QR स्कैन करें',
  'Promise to pay': 'भुगतान का वादा', 'Your promises': 'आपके वादे', 'Send promise': 'वादा भेजें', 'Sending…': 'भेज रहे हैं…', Date: 'तारीख', Note: 'नोट',
  'Settings': 'सेटिंग', 'Log out': 'लॉग आउट', 'Settings and log out': 'सेटिंग और लॉग आउट', 'Signed in as': 'इस नाम से साइन इन है',
  'Log out of this phone?': 'इस फ़ोन से लॉग आउट करें?', 'You will need your login and password to come back.': 'वापस आने के लिए लॉगिन और पासवर्ड चाहिए होगा।', 'Stay': 'रहने दें',
  'Call the Avatar office': 'अवतार ऑफिस को फ़ोन करें', 'Sign out': 'साइन आउट', 'Privacy policy': 'प्राइवेसी नीति', 'Delete my account': 'मेरा खाता हटाएँ',
  'Shop or electrician? Switch app': 'दुकान या इलेक्ट्रीशियन? ऐप बदलें', 'Electrician? Switch app': 'इलेक्ट्रीशियन? ऐप बदलें',
  'Product problem': 'प्रोडक्ट में खराबी', 'Warranty claim': 'वारंटी क्लेम', Product: 'प्रोडक्ट', 'What is wrong': 'क्या खराबी है', 'Bill number': 'बिल नंबर',
  'Send complaint': 'शिकायत भेजें', 'Send warranty claim': 'वारंटी क्लेम भेजें', Settled: 'निपट गए', 'Nothing open': 'कुछ खुला नहीं',
  'Problem & photo': 'खराबी और फ़ोटो', 'Check & send': 'जाँचें और भेजें', 'Step {n} of {m}': 'कदम {n} / {m}', Next: 'आगे',
  'No photo': 'कोई फ़ोटो नहीं', 'Write which product it is.': 'लिखिए कौन सा प्रोडक्ट है।', 'Write what is wrong with it.': 'लिखिए उसमें क्या खराबी है।',
  'Sending complaint…': 'शिकायत भेज रहे हैं…', 'Sending warranty claim…': 'वारंटी क्लेम भेज रहे हैं…', 'Sending order…': 'ऑर्डर भेज रहे हैं…',
  Received: 'मिल गई', 'Being worked on': 'काम चल रहा है', 'Visit planned': 'आने का दिन तय', 'Waiting for a part': 'पार्ट का इंतज़ार',
  'Replacement being arranged': 'बदलकर दे रहे हैं', Resolved: 'ठीक हो गया', 'Not accepted': 'मंज़ूर नहीं',
  'Handled by': 'कौन देख रहा है', 'Expected by': 'कब तक', 'Visit on': 'आने का दिन', 'Closed on': 'बंद हुई', 'Message from Avatar': 'अवतार का संदेश', 'What happened': 'क्या हुआ',
  'Save my shop details': 'मेरी दुकान की जानकारी सेव करें', 'Saving…': 'सेव हो रहा है…', 'Saved ✓': 'सेव हो गया ✓',
  'Tick the box above to save': 'सेव करने के लिए ऊपर का बॉक्स टिक करें', 'Language you prefer': 'आपकी पसंद की भाषा',
  Bill: 'बिल', 'Payment received': 'भुगतान मिला', 'Goods taken from you': 'आपसे लिया माल', 'Scheme bill': 'स्कीम बिल', 'Scheme credit': 'स्कीम क्रेडिट', 'Scheme charge': 'स्कीम वापस',
  'Rate difference': 'रेट का फ़र्क', Discount: 'छूट', 'Discount taken back': 'छूट वापस', 'Balance transfer': 'बैलेंस ट्रांसफर', Freight: 'भाड़ा',
  'Credit from Avatar': 'अवतार से क्रेडिट', 'Charge from Avatar': 'अवतार का चार्ज',
  'Credit note': 'क्रेडिट नोट', 'Debit note': 'डेबिट नोट', 'Paid to you': 'आपको दिया',
  'This year': 'इस साल', '3 months': '3 महीने', 'This month': 'इस महीने', 'My shop details': 'मेरी दुकान की जानकारी',
  'Ask anything electrical': 'बिजली से जुड़ा कुछ भी पूछें',
  'Wiring, fan size, MCB, earthing, why a light flickers, what to stock. In English or Hindi.': 'वायरिंग, पंखे का साइज़, MCB, अर्थिंग, लाइट क्यों टिमटिमाती है, क्या रखें। हिंदी या अंग्रेज़ी में।',
  'Measure it yourself': 'खुद नापें', Topics: 'विषय', 'All topics': 'सभी विषय', 'Avatar product guides': 'अवतार प्रोडक्ट गाइड',
  'Search {n} answers…': '{n} जवाबों में खोजें…', '{n} answer': '{n} जवाब', '{n} answers': '{n} जवाब', 'See prices': 'रेट देखें', Standard: 'मानक',
  'No ready answer for that': 'इसका तैयार जवाब नहीं है', 'Ask it and get an answer right away.': 'पूछिए, तुरंत जवाब मिलेगा।', 'Ask “{q}”': '“{q}” पूछें',
  'Learn is being set up': 'सीखें अभी तैयार हो रहा है', 'Ask any question with the Ask button meanwhile.': 'तब तक पूछें बटन से कोई भी सवाल पूछें।',
  'Your account, prices, orders, and any electrical question. Hindi, English or Hinglish. It checks your real figures first.': 'आपका खाता, रेट, ऑर्डर और बिजली का कोई भी सवाल। हिंदी, अंग्रेज़ी या हिंग्लिश में पूछिए। पहले आपका असली हिसाब देखता है।',
  'My account': 'मेरा खाता', 'Products and prices': 'प्रोडक्ट और रेट', 'Electrical help': 'बिजली की मदद',
  'Kitna baaki hai?': 'कितना बाकी है?', 'Mera last order kahan hai?': 'मेरा पिछला ऑर्डर कहाँ है?', 'Is mahine kitne ka maal liya?': 'इस महीने कितने का माल लिया?', 'Kaunse items short aaye?': 'कौन से आइटम कम आए?',
  '15W panel light ka rate': '15W पैनल लाइट का रेट', 'Pichli baar wire kitne ka liya?': 'पिछली बार वायर कितने का लिया?', 'Naye Avatar products dikhao': 'अवतार के नए प्रोडक्ट दिखाओ', 'Mere usual items order karo': 'मेरे रोज़ वाले आइटम ऑर्डर करो',
  '12x14 kamre ke liye kaunsa pankha?': '12x14 कमरे के लिए कौन सा पंखा?', 'Geyser ke liye kaunsa wire aur MCB?': 'गीज़र के लिए कौन सा वायर और MCB?', 'LED light flicker kyu karti hai?': 'LED लाइट टिमटिमाती क्यों है?', 'Dukaan ke liye kitni lights?': 'दुकान के लिए कितनी लाइट?',
  'Mera order kahan hai?': 'मेरा ऑर्डर कहाँ है?', '12x14 kamre ke liye pankha': '12x14 कमरे के लिए पंखा', 'Pichli baar panel kitne ka liya': 'पिछली बार पैनल कितने का लिया', 'Geyser ke liye kaunsa wire': 'गीज़र के लिए कौन सा वायर', 'Naye Avatar products': 'अवतार के नए प्रोडक्ट',
  '{n} ready answers': '{n} तैयार जवाब', 'Wiring, MCB, earthing, LED, fans, geysers. English and हिंदी': 'वायरिंग, MCB, अर्थिंग, LED, पंखे, गीज़र। अंग्रेज़ी और हिंदी में',
  Confirm: 'पक्का करें', 'Not now': 'अभी नहीं', 'Done ✓': 'हो गया ✓', 'Could not do that.': 'यह नहीं हो पाया।', 'Not sent': 'नहीं भेजा', Thinking: 'सोच रहा है',
  'Ask anything…': 'कुछ भी पूछिए…', Send: 'भेजें', 'Avatar AI is still learning and can be wrong. Your bill has the final price.': 'अवतार AI अभी सीख रहा है, गलती हो सकती है। सही रेट आपके बिल पर है।',
  'Could not reach Avatar. Check the internet and try again.': 'अवतार से जुड़ नहीं पाए। इंटरनेट देखकर फिर कोशिश करें।',
  'Too many questions at once. Please wait a few minutes.': 'एक साथ बहुत सवाल हो गए। कुछ मिनट रुकिए।',
  'Search a product or ask anything': 'प्रोडक्ट खोजें या कुछ भी पूछें', 'Search a product, or ask anything…': 'प्रोडक्ट खोजें या कुछ भी पूछें…', 'Search or ask': 'खोजें या पूछें', Back: 'पीछे', Clear: 'मिटाएँ',
  "Panel 15w, fan, 'kitna baaki hai'…": 'पैनल 15w, पंखा, कितना बाकी है…', Recent: 'हाल में खोजा', 'Try asking': 'ये पूछकर देखिए', 'Tip: tap the mic on your keyboard and speak in Hindi.': 'कीबोर्ड का माइक दबाकर हिंदी में बोल सकते हैं।',
  'Scanned unit {c}': 'स्कैन किया यूनिट {c}', 'In warranty till {d}': '{d} तक वारंटी में',
  'Not in {x}. The nearest sizes:': '{x} में नहीं है। सबसे पास के साइज़:', 'Not exactly that. These are close:': 'बिल्कुल वही नहीं मिला। ये मिलते-जुलते हैं:', 'Showing results for {x}': '{x} के नतीजे',
  'Products · your price': 'प्रोडक्ट · आपका रेट', Answer: 'जवाब', 'No product by that name. Ask Avatar, it will find it.': 'इस नाम का प्रोडक्ट नहीं मिला। अवतार से पूछिए, वह ढूँढ देगा।',
  'How many lights?': 'कितनी लाइट?', 'Panels, downlights, battens': 'पैनल, डाउनलाइट, बैटन', 'Fan size': 'पंखे का साइज़', 'Sweep and how many': 'कितना बड़ा और कितने', 'Wire & MCB': 'वायर और MCB', 'For any load': 'किसी भी लोड के लिए', 'Geyser size': 'गीज़र का साइज़', 'Litres for a family': 'परिवार के लिए कितने लीटर',
  'Less: {x}': 'कम करें: {x}', 'More: {x}': 'बढ़ाएँ: {x}', ft: 'फुट', m: 'मीटर', Room: 'कमरा', Length: 'लंबाई', Width: 'चौड़ाई', Fitting: 'कौन सी लाइट',
  Bedroom: 'बेडरूम', Living: 'बैठक', Kitchen: 'रसोई', Study: 'पढ़ाई का कमरा', Office: 'ऑफिस', Showroom: 'शोरूम', Godown: 'गोदाम', Panels: 'पैनल', Downlights: 'डाउनलाइट', Battens: 'बैटन',
  '≈{n} lumens each': 'हर एक ≈{n} लुमेन', 'Light colour': 'लाइट का रंग', Warm: 'वॉर्म', Neutral: 'नैचुरल', Cool: 'कूल', '{n} lux target': '{n} लक्स चाहिए',
  'Avatar panels · your price': 'अवतार पैनल · आपका रेट', 'Avatar downlights · your price': 'अवतार डाउनलाइट · आपका रेट', 'Avatar battens · your price': 'अवतार बैटन · आपका रेट',
  Sweep: 'पंखे का साइज़', Fans: 'पंखे', '{n} sq ft room': '{n} वर्ग फुट कमरा', 'Blades 8–9 ft above the floor. BLDC fans use about half the power.': 'पंखा ज़मीन से 8–9 फुट ऊपर रखें। BLDC पंखा लगभग आधी बिजली लेता है।', 'Avatar ceiling fans · your price': 'अवतार सीलिंग फैन · आपका रेट',
  "What's on the circuit": 'इस लाइन पर क्या चलेगा', 'Distance from the MCB box': 'MCB बॉक्स से दूरी', 'Lights & fans': 'लाइट और पंखे', '16A sockets': '16A सॉकेट', '1.5 ton AC': '1.5 टन AC', '2 ton AC': '2 टन AC', 'Geyser 2 kW': 'गीज़र 2 kW', 'Geyser 3 kW': 'गीज़र 3 kW', 'Pump 1 HP': 'पंप 1 HP', Induction: 'इंडक्शन',
  Wire: 'वायर', 'mm² · {n}% drop': 'mm² · {n}% वोल्टेज कम', 'C-curve': 'C टाइप', 'B or C-curve': 'B या C टाइप', 'About {n} A. Every circuit needs an earth and a 30 mA RCCB.': 'लगभग {n} A। हर लाइन में अर्थिंग और 30 mA RCCB ज़रूरी है।',
  'Avatar {n} mm² wire · your price': 'अवतार {n} mm² वायर · आपका रेट', 'Avatar {n} A MCB · your price': 'अवतार {n} A MCB · आपका रेट',
  'People bathing': 'नहाने वाले लोग', 'How they bathe': 'कैसे नहाते हैं', Bucket: 'बाल्टी', Shower: 'शावर', Tub: 'टब', 'Cold place (hills, winter)': 'ठंडी जगह (पहाड़, सर्दी)', Yes: 'हाँ', No: 'नहीं',
  Geyser: 'गीज़र', 'one size up for cold water': 'ठंडे पानी के लिए एक साइज़ बड़ा', storage: 'स्टोरेज', 'Heats in': 'कितनी देर में गरम', '{n} min': '{n} मिनट', 'with 2 kW': '2 kW से', 'Avatar {n} L geysers · your price': 'अवतार {n} L गीज़र · आपका रेट',
  'On the way': 'रास्ते में', 'Part sent': 'कुछ माल भेजा', 'Held up': 'रुका हुआ', Order: 'ऑर्डर', 'Still owed': 'आना बाकी', 'Still to come': 'आना बाकी', 'still to come': 'आना बाकी', 'expected {d}': '{d} तक आएगा', '. ': '। ',
  'On payment hold': 'भुगतान के लिए रुका है', 'On payment hold — please pay {a}': 'भुगतान के लिए रुका है — {a} दीजिए',
  'Your orders will be sent once the payment is in. Call us if you have paid.': 'भुगतान आते ही आपके ऑर्डर भेज देंगे। दे चुके हैं तो हमें फ़ोन कीजिए।', 'This order will be sent once the payment is in. Call us if you have paid.': 'भुगतान आते ही यह ऑर्डर भेज देंगे। दे चुके हैं तो हमें फ़ोन कीजिए।',
  'Orders you send show here until they are delivered.': 'आपके भेजे ऑर्डर पहुँचने तक यहाँ दिखते हैं।', 'Avatar cancelled this order. Tap to ask why.': 'अवतार ने यह ऑर्डर रद्द किया। कारण पूछने के लिए दबाएँ।', 'Avatar did not write a reason.': 'अवतार ने कारण नहीं लिखा।',
  'Nothing is owed to you': 'आपका कोई माल बाकी नहीं', 'When a bill goes out with fewer items than you ordered, the missing items show here.': 'जब ऑर्डर से कम माल जाता है, तो बाकी आइटम यहाँ दिखते हैं।',
  '{n} ordered': '{n} ऑर्डर किए', '{n} confirmed': '{n} पक्के', '{n} sent': '{n} भेजे', '{n} short': '{n} कम', '{n} still to come': '{n} आने बाकी', '{a} each': '{a} का एक',
  Pending: 'बाकी', 'Follow-up Required': 'देख रहे हैं', Recovered: 'मिल गया', 'Partially Recovered': 'कुछ मिल गया',
  'Part of it on the way': 'कुछ माल रास्ते में', 'Delivery held up, Avatar is on it': 'डिलीवरी रुकी है, अवतार देख रहा है',
  'No updates yet': 'अभी कोई अपडेट नहीं', 'Your orders, bills, dispatches, payments and complaints show here as they happen.': 'आपके ऑर्डर, बिल, डिलीवरी, भुगतान और शिकायत की खबर यहाँ दिखती है।',
  '{n} new messages': '{n} नए मैसेज', Messages: 'मैसेज', 'Messages from Avatar': 'अवतार के मैसेज', 'No messages yet': 'अभी कोई मैसेज नहीं', 'News, offers, replies and order updates from Avatar show here.': 'अवतार की खबर, ऑफर, जवाब और ऑर्डर के अपडेट यहाँ दिखते हैं।',
  'Share {n} bill as PDF': '{n} बिल PDF में भेजें', 'Share {n} bills as PDF': '{n} बिल PDF में भेजें', 'Share statement as PDF': 'खाता विवरण PDF में भेजें',
  'Paid / not paid: your balance of {a} is counted against your newest bills; payments clear the oldest bills first.': 'चुका दिया / बाकी: आपका भुगतान पहले पुराने बिल में लगता है, इसलिए {a} का बाकी आपके नए बिलों पर दिखता है।', 'Nothing is due, so every bill is paid.': 'कुछ बाकी नहीं, सब बिल चुका दिए।',
  'No bills in this period': 'इस समय में कोई बिल नहीं', 'No statement for this period': 'इस समय का कोई हिसाब नहीं', Opening: 'शुरू का बाकी', Closing: 'अब का बाकी', 'Paid in this period': 'इस समय में दिया', 'No payments in this period': 'इस समय में कोई भुगतान नहीं', 'No entries in this period': 'इस समय में कोई एंट्री नहीं',
  'balance {a}': 'बाकी {a}', 'you owe more': 'बाकी बढ़ा', 'you owe less': 'बाकी घटा',
  'Download bill PDF': 'बिल का PDF लें', 'Download credit note PDF': 'क्रेडिट नोट का PDF लें', 'Download debit note PDF': 'डेबिट नोट का PDF लें', 'Making the PDF…': 'PDF बन रहा है…', 'The PDF is saved on this phone.': 'PDF इस फ़ोन में सेव हो गया।',
  'This phone could not open the PDF. Try again.': 'यह फ़ोन PDF नहीं खोल पाया। फिर कोशिश करें।', 'Could not make the PDF.': 'PDF नहीं बन पाया।', 'This bill is not ready yet.': 'यह बिल अभी तैयार नहीं।',
  'There is no PDF for this entry. Bills, credit notes and debit notes from Avatar have one.': 'इस एंट्री का PDF नहीं होता। अवतार के बिल, क्रेडिट नोट और डेबिट नोट का होता है।',
  'Cheque returned': 'चेक वापस आया', 'Cheque return charge': 'चेक वापसी का चार्ज', 'Credited to you': 'आपके खाते में जमा', 'your bill no. {n}': 'आपका बिल नं. {n}', 'ref {n}': 'रेफ. {n}', ' = {g}, less {d}% discount': ' = {g}, {d}% छूट घटाकर',
  'CGST (tax)': 'CGST (टैक्स)', 'SGST (tax)': 'SGST (टैक्स)', 'IGST (tax)': 'IGST (टैक्स)', 'Cess (tax)': 'सेस (टैक्स)', 'TCS (tax)': 'TCS (टैक्स)', 'TDS (tax)': 'TDS (टैक्स)', 'Round off': 'राउंड-ऑफ',
  'Bank charges': 'बैंक चार्ज', 'Written off': 'माफ़ किया', 'Other charge': 'दूसरा चार्ज', 'Other deduction': 'दूसरी कटौती', Payment: 'भुगतान', 'Moved to or from another account': 'दूसरे खाते से या खाते में',
  Name: 'नाम', Bank: 'बैंक', 'Account number': 'खाता नंबर', IFSC: 'IFSC कोड', Update: 'बदलें', 'e.g. 5000': 'जैसे 5000',
  'Pay Avatar the way you do now (cheque, cash or bank). For the bank details, ask the Avatar office:': 'जैसे अभी देते हैं वैसे ही दीजिए (चेक, नकद या बैंक)। बैंक की जानकारी अवतार ऑफिस से लें:',
  'Pay Avatar the way you do now (cheque, cash or bank). For the bank details, ask the Avatar office or your salesman.': 'जैसे अभी देते हैं वैसे ही दीजिए (चेक, नकद या बैंक)। बैंक की जानकारी अवतार ऑफिस या अपने सेल्समैन से लें।',
  'A payment shows in Payments once the office enters it in the books. Paying later? Send a promise below.': 'ऑफिस के चढ़ाने के बाद भुगतान यहाँ दिखता है। बाद में देंगे? नीचे से वादा भेजें।',
  'Tell Avatar when you will pay (you owe {a}). It helps your next orders go through.': 'अवतार को बताइए कब देंगे (आपका बाकी {a})। इससे आपके अगले ऑर्डर आसानी से जाते हैं।', 'Tell Avatar when you will pay. It helps your next orders go through.': 'अवतार को बताइए कब देंगे। इससे आपके अगले ऑर्डर आसानी से जाते हैं।',
  'Amount (₹)': 'रकम (₹)', 'I will pay by': 'इस तारीख तक दूँगा', 'That is more than you owe. What is it for?': 'यह आपके बाकी से ज़्यादा है। किसके लिए है?', 'For example: also the next order': 'जैसे: अगले ऑर्डर के लिए भी', 'Note (optional)': 'नोट (अगर चाहें)', 'Cheque, UPI, cash…': 'चेक, UPI, नकद…',
  'Thank you. Avatar has your promise of {a} by {d}.': 'धन्यवाद। {d} तक {a} देने का आपका वादा अवतार को मिल गया।', 'Could not send.': 'नहीं भेज पाए।',
  'No promises yet': 'अभी कोई वादा नहीं', 'Promises you send show here with what happened to them.': 'आपके भेजे वादे और उनका क्या हुआ, यहाँ दिखता है।', '{a} by {d}': '{d} तक {a}', 'Made {d}': '{d} को किया', 'Made {d} by {who}': '{d} को {who} ने किया', 'your salesman': 'आपके सेल्समैन',
  'For a product that failed within its warranty. Add the bill number and a photo of the product (and its serial number, if it has one).': 'जो प्रोडक्ट वारंटी में खराब हुआ, उसके लिए। बिल नंबर और प्रोडक्ट की फ़ोटो लगाइए (सीरियल नंबर हो तो उसकी भी)।',
  'Tell us what is wrong and the Avatar service team will get back to you.': 'क्या खराबी है बताइए, अवतार की सर्विस टीम आपसे बात करेगी।',
  'e.g. Avatar 20W LED batten': 'जैसे Avatar 20W LED बैटन', 'e.g. 2 pieces stopped working after a week': 'जैसे 2 पीस एक हफ़्ते में बंद हो गए', 'e.g. OCT/359': 'जैसे OCT/359', 'Helps us check the warranty': 'इससे वारंटी देखने में मदद मिलती है', 'If you have it': 'अगर आपके पास हो',
  Photos: 'फ़ोटो', 'Photo {n}': 'फ़ोटो {n}', 'Remove photo {n}': 'फ़ोटो {n} हटाएँ', '+ Photo': '+ फ़ोटो', 'Could not add the photo.': 'फ़ोटो नहीं लग पाई।', 'Write the product and what is wrong with it.': 'प्रोडक्ट और उसकी खराबी लिखिए।', 'Something went wrong.': 'कुछ गड़बड़ हो गई।', 'Something went wrong. Please try again.': 'कुछ गड़बड़ हो गई। फिर कोशिश करें।',
  'Photos must be JPEG, PNG or WebP.': 'फ़ोटो JPEG, PNG या WebP में हो।', 'Each photo must be under 6 MB.': 'हर फ़ोटो 6 MB से छोटी हो।',
  'Complaint {n} is sent. The Avatar team will look at it and you can follow it below.': 'शिकायत {n} भेज दी। अवतार की टीम देखेगी, आप नीचे देख सकते हैं कि क्या हुआ।', 'Warranty claim {n} is sent. The Avatar team will look at it and you can follow it below.': 'वारंटी क्लेम {n} भेज दिया। अवतार की टीम देखेगी, आप नीचे देख सकते हैं कि क्या हुआ।',
  'Complaints and warranty claims you send show here until they are settled.': 'आपकी शिकायत और वारंटी क्लेम निपटने तक यहाँ दिखते हैं।',
  'Closed {d}': '{d} को बंद हुई', '{who} visits {d}': '{who} {d} को आएगा', 'Service centre': 'सर्विस सेंटर', 'With {who}': '{who} के पास है', 'With {who}, expected by {d}': '{who} के पास है, {d} तक होने की उम्मीद',
  'Avatar will give it to a service centre; expected by {d}': 'अवतार इसे सर्विस सेंटर को देगा; {d} तक होने की उम्मीद', 'Avatar will give it to a service centre': 'अवतार इसे सर्विस सेंटर को देगा',
  'Happy Code {n}: tell it to the technician only when the job is done.': 'हैप्पी कोड {n}: काम पूरा होने पर ही मैकेनिक को बताइए।', 'sent {d}': '{d} को भेजी', 'bill {n}': 'बिल {n}', 'Avatar service team': 'अवतार सर्विस टीम',
  'Seen something cheaper or better at another company?': 'किसी और कंपनी में सस्ता या बेहतर देखा?', 'Show us. We check every report, and if it holds up we match the price for you or tell you what we will change.': 'हमें दिखाइए। हम हर बात जाँचते हैं। सही निकली तो आपको वही रेट देंगे या बताएँगे कि क्या ठीक करेंगे।',
  'Cheaper price': 'सस्ता रेट', 'Send the bill with the rate': 'रेट वाला बिल भेजिए', 'Better quality': 'बेहतर क्वालिटी', 'Send photos or a video': 'फ़ोटो या वीडियो भेजिए',
  'Your reports': 'आपकी भेजी जानकारी', 'No open reports': 'अभी कुछ खुला नहीं', 'Reports you send show here with each step until they are settled.': 'आप जो भेजते हैं, वह निपटने तक हर कदम के साथ यहाँ दिखता है।',
  'The video is too big (up to 40 MB). Record a shorter one, about 30 seconds.': 'वीडियो बहुत बड़ा है (40 MB तक)। लगभग 30 सेकंड का छोटा बनाइए।', 'The photo is too big (up to 12 MB).': 'फ़ोटो बहुत बड़ी है (12 MB तक)।',
  "Write the competitor's product.": 'दूसरी कंपनी का प्रोडक्ट लिखिए।', "Write the competitor's rate from the bill.": 'बिल पर लिखा उनका रेट डालिए।', "Add a photo of the competitor's bill with the rate on it.": 'उनके बिल की फ़ोटो लगाइए जिस पर रेट हो।', 'Add at least one photo or video of the product.': 'प्रोडक्ट की कम से कम एक फ़ोटो या वीडियो लगाइए।',
  'Starting…': 'शुरू हो रहा है…', 'Sending video {i} of {n}…': 'वीडियो {i}/{n} जा रहा है…', 'Sending photo {i} of {n}…': 'फ़ोटो {i}/{n} जा रही है…', 'Tap Send again to carry on.': 'आगे बढ़ने के लिए फिर भेजें दबाइए।', Cancel: 'रद्द करें',
  "Competitor's brand": 'दूसरी कंपनी का नाम', 'e.g. Brand name on the box': 'जैसे डिब्बे पर लिखा नाम', 'Their product': 'उनका प्रोडक्ट', 'e.g. 20W LED batten, 4 ft': 'जैसे 20W LED बैटन, 4 फुट', 'Our product it beats': 'हमारा कौन सा प्रोडक्ट', 'If you know it. Pick from the list or type it in your words.': 'पता हो तो। लिस्ट से चुनिए या अपने शब्दों में लिखिए।', 'e.g. 9W bulb, or pick from our list': 'जैसे 9W बल्ब, या लिस्ट से चुनिए',
  'Their rate (per piece, on the bill)': 'उनका रेट (एक पीस का, बिल पर)', 'Their rate': 'उनका रेट', 'If you know it': 'पता हो तो', 'Where you saw it': 'कहाँ देखा', 'Shop or town': 'दुकान या शहर', 'Anything else': 'और कुछ', 'What is better about it': 'उसमें क्या बेहतर है',
  'e.g. they give this rate on 50 pieces': 'जैसे यह रेट 50 पीस पर मिलता है', 'e.g. brighter, thicker body, 3 years warranty': 'जैसे ज़्यादा रोशनी, मोटी बॉडी, 3 साल वारंटी',
  'Bill photo': 'बिल की फ़ोटो', 'The whole bill, rate readable. Send the photo as it is, not a screenshot.': 'पूरा बिल, रेट साफ़ दिखे। असली फ़ोटो भेजिए, स्क्रीनशॉट नहीं।', Change: 'बदलें', '+ Bill': '+ बिल', 'Product photos': 'प्रोडक्ट की फ़ोटो', 'If you can': 'हो सके तो', Video: 'वीडियो', 'Short, about 30 seconds: show it working': 'छोटा, लगभग 30 सेकंड: चलता हुआ दिखाइए', '+ Video': '+ वीडियो', 'Send to Avatar': 'अवतार को भेजें', sent: 'भेज दिया',
  'Your rate with us': 'हमारे यहाँ आपका रेट', 'Our product': 'हमारा प्रोडक्ट', '{n} photo': '{n} फ़ोटो', '{n} photos': '{n} फ़ोटो', '{n} video': '{n} वीडियो', '{n} videos': '{n} वीडियो', 'No pictures yet': 'अभी कोई फ़ोटो नहीं',
  'your rate is now {a} until {d}. Orders from the app get it on their own.': 'आपका रेट अब {d} तक {a} है। ऐप से ऑर्डर पर अपने आप लगेगा।', 'You said it is sent on {d}. We will tell you when it arrives.': 'आपने बताया कि {d} को भेजा। पहुँचते ही बताएँगे।', 'How you sent it (salesman, transport, bill no.)': 'कैसे भेजा (सेल्समैन, ट्रांसपोर्ट, बिल नं.)', "I've sent the product": 'मैंने प्रोडक्ट भेज दिया', 'Remove (not sent)': 'हटाएँ (भेजा नहीं)', 'Take it back': 'वापस लें',
  'Price matched': 'वही रेट दिया', Accepted: 'मान लिया', 'Not sent yet': 'अभी नहीं भेजा', Sent: 'भेज दिया', 'Being checked': 'जाँच हो रही है', 'Send us the product': 'प्रोडक्ट हमें भेजिए', 'Product received': 'प्रोडक्ट मिल गया', Withdrawn: 'वापस लिया',
  'You have started many reports today. Send the ones you have first.': 'आज बहुत सारी शुरू कर चुके हैं। पहले वही भेजिए।', 'This report is already sent.': 'यह पहले ही भेज दी है।', 'This report is already being checked.': 'इसकी जाँच शुरू हो चुकी है।', 'The file was empty. Try again.': 'फ़ाइल खाली थी। फिर कोशिश करें।', 'The file is too big.': 'फ़ाइल बहुत बड़ी है।',
  'Could not send the order. Try again.': 'ऑर्डर नहीं गया। फिर कोशिश करें।', 'Find products and see your price in Products, then add them here.': 'खरीदें में प्रोडक्ट और अपना रेट देखिए, फिर यहाँ जोड़िए।', 'Browse products': 'प्रोडक्ट देखें',
  'Tap again to empty the cart': 'कार्ट खाली करने के लिए फिर दबाएँ', 'Items at your rates': 'आपके रेट पर माल', 'Total with GST': 'GST के साथ कुल', 'Total so far': 'अब तक कुल', 'rest on the bill': 'बाकी बिल पर', 'It is right, send it': 'सही है, भेज दें', 'Delivery time, transport, anything else': 'कब चाहिए, ट्रांसपोर्ट, या कुछ और',
  'Send order · {a}': 'ऑर्डर भेजें · {a}', 'Send order and share on WhatsApp': 'ऑर्डर भेजें और WhatsApp पर भी', '+ Add more products': '+ और प्रोडक्ट जोड़ें', 'Prices are your rates today. Avatar reviews every order and confirms the final quantities and amount on the bill.': 'ये आपके आज के रेट हैं। अवतार हर ऑर्डर देखता है; पक्की गिनती और रकम बिल पर होगी।',
  'Order sent!': 'ऑर्डर भेज दिया!', 'Order {n} is with Avatar.': 'ऑर्डर {n} अवतार के पास पहुँच गया।', "You'll see it confirmed here.": 'पक्का होते ही यहाँ दिखेगा।', 'Track it →': 'कहाँ है, देखें →',
  'Order {n} sent. Avatar will review and confirm it; follow it below.': 'ऑर्डर {n} भेज दिया। अवतार देखकर पक्का करेगा; नीचे देखते रहिए।', 'Share it on WhatsApp →': 'WhatsApp पर भेजें →',
  Add: 'जोड़ें', ADD: 'जोड़ें', 'Add {n}': '{n} जोड़ें', 'One less': 'एक कम', 'One more': 'एक और', Quantity: 'गिनती', 'Price…': 'रेट…', 'Rate on bill': 'रेट बिल पर', Soon: 'जल्द', 'Coming soon': 'जल्द आ रहा है', 'Code {n}': 'कोड {n}',
  RGB: 'रंग-बिरंगी', Red: 'लाल', Green: 'हरी', Blue: 'नीली', Pink: 'गुलाबी', Golden: 'सुनहरी',
  'Share with customer': 'ग्राहक को भेजें', 'Ask about it': 'इसके बारे में पूछें', 'More in {n}': '{n} में और', 'More like this': 'ऐसे ही और', 'Customers ask': 'ग्राहक पूछते हैं', 'Could not load the product list': 'प्रोडक्ट लिस्ट नहीं खुली', 'Photo of {n}': '{n} की फ़ोटो',
  'You usually buy': 'जो आप अक्सर लेते हैं', More: 'और', '{n} product': '{n} प्रोडक्ट', '{n} products': '{n} प्रोडक्ट', 'Other items': 'बाकी सामान', '{n} Avatar product': 'अवतार के {n} प्रोडक्ट', '{n} Avatar products': 'अवतार के {n} प्रोडक्ट', 'Nothing matches "{q}"': '"{q}" नहीं मिला', 'Try fewer words, a code or the wattage. We have noted what you looked for.': 'कम शब्द, कोड या वॉट लिखकर देखिए। आपने क्या खोजा, हमने लिख लिया है।',
  'Search in {n}': '{n} में खोजें', 'Search in your usual': 'अपने आइटम में खोजें', All: 'सभी', 'Nothing matches': 'कुछ नहीं मिला', 'Nothing here yet': 'यहाँ अभी कुछ नहीं', 'Try fewer words.': 'कम शब्द लिखकर देखिए।', 'Ask Avatar to add it to your price list.': 'अवतार से कहिए कि आपकी रेट लिस्ट में जोड़ दे।',
  'division:lighting': 'लाइट', 'division:switches': 'स्विच', 'division:fans-appliances': 'पंखे और उपकरण', 'division:wires-pipes': 'तार और पाइप', 'division:more': 'और',
  'Write to the Avatar team and your salesman. You get a notification when they answer.': 'अवतार की टीम और अपने सेल्समैन को लिखिए। जवाब आते ही सूचना मिलेगी।', 'Ask about an order, a rate, a scheme, anything.': 'ऑर्डर, रेट, स्कीम, कुछ भी पूछिए।', Message: 'मैसेज',
  Asked: 'माँगा', Approved: 'मंज़ूर', 'On hold': 'रुका है', 'On its way': 'आ रहा है', 'Not this time': 'इस बार नहीं', 'Pick what you need.': 'क्या चाहिए, चुनिए।', 'Asked for a {x}. Avatar will let you know here and by notification.': '{x} माँग लिया। अवतार यहाँ और सूचना से बताएगा।',
  'What would help your shop sell more?': 'ज़्यादा बेचने में आपकी दुकान को क्या मदद चाहिए?', 'Naye products dikhao': 'नए प्रोडक्ट दिखाओ',
  'Please ask the office why.': 'कारण ऑफिस से पूछ लीजिए।', 'Only part confirmed: {n} of {all} pieces': 'कुछ ही पक्का हुआ: {all} में से {n} पीस',
  'after 1 order not billed yet': '1 ऑर्डर घटाकर, जिसका बिल बाकी है', 'after {n} orders not billed yet': '{n} ऑर्डर घटाकर, जिनका बिल बाकी है',
  'What would help your shop sell more Avatar?': 'अवतार ज़्यादा बेचने में आपकी दुकान को क्या मदद चाहिए?', 'Anything to add': 'और कुछ बताना हो', 'Size, where it goes, how many': 'साइज़, कहाँ लगेगा, कितने', 'e.g. 6 ft board above the counter': 'जैसे काउंटर के ऊपर 6 फुट का बोर्ड', 'What you asked for': 'आपने क्या माँगा', 'Nothing asked yet': 'अभी कुछ नहीं माँगा', 'Boards, display material and more: ask above.': 'बोर्ड, डिस्प्ले का सामान और बहुत कुछ: ऊपर से माँगिए।',
  Board: 'बोर्ड', Shirt: 'शर्ट', Pen: 'पेन', Gift: 'गिफ्ट', 'Display material': 'डिस्प्ले का सामान',
  'Tell Avatar about your shop': 'अवतार को अपनी दुकान के बारे में बताइए', 'So we can show you the right products and schemes, plan deliveries and wish you on your days. Fill only what you like.': 'ताकि हम सही प्रोडक्ट और स्कीम दिखा सकें, माल समय पर भेजें और आपके खास दिन पर बधाई दें। जो चाहें वही भरिए।', 'Done: {p}%': 'पूरा: {p}%',
  You: 'आप', "Owner's name": 'मालिक का नाम', 'Who places orders (if someone else)': 'ऑर्डर कौन देता है (कोई और हो तो)', 'WhatsApp number': 'WhatsApp नंबर', Email: 'ईमेल', Birthday: 'जन्मदिन', Anniversary: 'शादी की सालगिरह', 'Best time to call': 'फ़ोन करने का सही समय', 'e.g. 11 am to 1 pm': 'जैसे सुबह 11 से दोपहर 1',
  'Your shop': 'आपकी दुकान', 'Type of shop': 'कैसी दुकान', Size: 'साइज़', 'People working': 'काम करने वाले', 'Years in business': 'कितने साल से', 'Who buys from you': 'आपसे कौन खरीदता है', 'Electricians who buy from you (about)': 'आपसे खरीदने वाले इलेक्ट्रीशियन (लगभग)', 'What you sell': 'आप क्या बेचते हैं', 'Brands you keep': 'कौन से ब्रांड रखते हैं', 'e.g. Havells, Syska, Anchor': 'जैसे Havells, Syska, Anchor',
  'Electrical goods you buy in a month (all suppliers)': 'महीने में बिजली का कितना माल लेते हैं (सबसे मिलाकर)', 'What would help you most': 'सबसे ज़्यादा मदद किससे होगी', 'Shop location': 'दुकान की जगह', "Use my shop's location": 'मेरी दुकान की जगह लें', Added: 'जुड़ गई', 'Only when you tap; helps delivery': 'सिर्फ़ दबाने पर; माल पहुँचाने में मदद',
  'I agree to share these details with Avatar Electricals to get products, offers, schemes, deliveries and messages suited to my shop. Avatar will not sell them. I can change or remove them here, or ask my salesman to delete them.': 'मैं ये जानकारी अवतार इलेक्ट्रिकल्स को देने के लिए सहमत हूँ, ताकि मेरी दुकान के हिसाब से प्रोडक्ट, ऑफर, स्कीम, डिलीवरी और मैसेज मिलें। अवतार इसे बेचेगा नहीं। मैं इसे यहाँ बदल या हटा सकता हूँ, या सेल्समैन से कहकर मिटवा सकता हूँ।',
  'This phone cannot share its location.': 'यह फ़ोन अपनी जगह नहीं बता सकता।', 'Location added. Save to keep it.': 'जगह जुड़ गई। रखने के लिए सेव कीजिए।', 'Location was not shared. You can allow it in the phone settings and try again.': 'जगह नहीं मिली। फ़ोन की सेटिंग में इजाज़त देकर फिर कोशिश कीजिए।', 'Saved. Your profile is {p}% complete.': 'सेव हो गया। आपकी जानकारी {p}% पूरी है।', 'Could not save.': 'सेव नहीं हुआ।',
  'Electrical shop': 'बिजली की दुकान', 'Lighting showroom': 'लाइट का शोरूम', 'Hardware & sanitary': 'हार्डवेयर और सैनिटरी', 'Electrician / contractor': 'इलेक्ट्रीशियन / ठेकेदार', 'Builder supply': 'बिल्डर को सप्लाई', Other: 'कुछ और',
  'Small counter': 'छोटा काउंटर', 'Medium shop': 'मध्यम दुकान', 'Big shop': 'बड़ी दुकान', 'Showroom with display': 'डिस्प्ले वाला शोरूम', Homes: 'घर वाले', Electricians: 'इलेक्ट्रीशियन', Builders: 'बिल्डर', Shops: 'दुकानें', Offices: 'ऑफिस', 'Government work': 'सरकारी काम', Hotels: 'होटल', Farms: 'खेत',
  'LED lights': 'LED लाइट', 'Panels & downlights': 'पैनल और डाउनलाइट', 'Decorative lights': 'सजावटी लाइट', 'Outdoor & street lights': 'बाहर और स्ट्रीट लाइट', 'Water heaters': 'गीज़र', Appliances: 'घर के उपकरण', 'Switches & sockets': 'स्विच और सॉकेट', 'MCB & DB': 'MCB और DB', 'Wires & cables': 'तार और केबल', 'Pipes & conduit': 'पाइप और कंड्यूट', Solar: 'सोलर', Inverters: 'इन्वर्टर',
  'Under ₹50,000': '₹50,000 से कम', '₹50,000 – 2 lakh': '₹50,000 – 2 लाख', '₹2 – 5 lakh': '₹2 – 5 लाख', '₹5 – 10 lakh': '₹5 – 10 लाख', 'Over ₹10 lakh': '₹10 लाख से ज़्यादा',
  'New products': 'नए प्रोडक्ट', 'Schemes & gifts': 'स्कीम और गिफ्ट', Credit: 'उधार', 'Product training': 'प्रोडक्ट की ट्रेनिंग', 'Fast delivery': 'जल्दी डिलीवरी', 'Electrician meets': 'इलेक्ट्रीशियन मीटिंग',
  Hindi: 'हिंदी', English: 'English', Hinglish: 'Hinglish', 'Kumaoni / Garhwali': 'कुमाऊँनी / गढ़वाली',
  'Order, track and see your account': 'ऑर्डर दें, देखें कहाँ है, और अपना खाता देखें', 'Login id': 'लॉगिन आईडी', Password: 'पासवर्ड', 'Signing in…': 'खुल रहा है…', 'Sign in': 'साइन इन करें', 'No login yet? Ask your Avatar salesman.': 'लॉगिन नहीं है? अपने अवतार सेल्समैन से कहिए।', 'Enter your login id and password.': 'लॉगिन आईडी और पासवर्ड भरिए।', 'Could not sign in.': 'साइन इन नहीं हुआ।',
  'Check the internet and try again.': 'इंटरनेट देखकर फिर कोशिश करें।', 'Trying again…': 'फिर कोशिश हो रही है…', Retry: 'फिर कोशिश करें', 'Try again': 'फिर कोशिश करें', 'Couldn’t load': 'नहीं खुला', 'Could not load.': 'नहीं खुला।', 'Could not load your account.': 'आपका खाता नहीं खुला।', 'No answer': 'जवाब नहीं मिला।', Close: 'बंद करें', 'Clear search': 'खोज हटाएँ', Loading: 'लोड हो रहा है', Language: 'भाषा', 'Quick actions': 'जल्दी के काम',
  'No minus numbers': 'माइनस नहीं चलेगा', 'Whole numbers only': 'पूरी गिनती लिखिए', 'Numbers only': 'सिर्फ़ नंबर लिखिए', 'target {n}': 'लक्ष्य {n}', 'UPI QR for {n}': '{n} का UPI QR', 'Could not open Loyalty. Try again.': 'लॉयल्टी नहीं खुला। फिर कोशिश करें।', 'Could not make the bill PDF.': 'बिल का PDF नहीं बन पाया।',
  'Cannot reach Avatar': 'अवतार से जुड़ नहीं पा रहे', "You're offline": 'इंटरनेट बंद है', 'today {t}': 'आज {t}', ' — showing what was saved {when}.': ' — {when} का सेव किया हुआ दिखा रहे हैं।', ' — showing what is saved on this phone.': ' — इस फ़ोन में सेव किया हुआ दिखा रहे हैं।', ' Placing an order needs the internet.': ' ऑर्डर देने के लिए इंटरनेट चाहिए।', ' Orders you save go when the network is back.': ' सेव किए ऑर्डर इंटरनेट आते ही चले जाएँगे।',
  'Confirmed, entered in our books': 'पक्का, हमारी बही में चढ़ गया', 'Bill made': 'बिल बन गया', Packed: 'पैक हो गया',
  'Bill made, not sent yet': 'बिल बन गया, अभी भेजा नहीं', probably: 'शायद', bill: 'बिल', 'Bill date': 'बिल की तारीख',
};

export function tr(lang: Lang, text: string, vars?: Record<string, string | number>): string {
  const base = lang === 'hi' ? HI[text] ?? text : text;
  return vars ? base.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : base;
}

export const langOfProfile = (choice: string | null | undefined): Lang | null => (!choice ? null : /hindi|kumaoni|garhwali/i.test(choice) ? 'hi' : 'en');

type Ctx = { lang: Lang; hindi: boolean; setLang: (l: Lang) => void; t: (text: string, vars?: Record<string, string | number>) => string; line: (text: string) => string; reason: (text: string) => string };
const asIs = (s: string) => s;
const lineHi = (s: string) => { const h = hindiLine(s); return h === s ? HI[s] ?? s : h; };
const sayHi: Say = (s, v) => (s in HI ? tr('hi', s, v) : lineHi(s));
const sayEn: Say = (s, v) => tr('en', s, v);
const LangCtx = createContext<Ctx>({ lang: 'en', hindi: false, setLang: () => {}, t: (s, v) => tr('en', s, v), line: asIs, reason: asIs });

const stored = (): Lang | null => { try { const v = localStorage.getItem(KEY); return v === 'hi' || v === 'en' ? v : null; } catch { return null; } };

export function LangProvider({ preferred, children }: { preferred?: string | null; children: React.ReactNode }) {
  const [lang, setState] = useState<Lang>(() => stored() || 'en');
  useEffect(() => { if (!stored()) { const p = langOfProfile(preferred); if (p) setState(p); } }, [preferred]);
  const setLang = useCallback((l: Lang) => { setState(l); try { localStorage.setItem(KEY, l); } catch {  } }, []);
  useEffect(() => { document.documentElement.lang = lang === 'hi' ? 'hi' : 'en'; }, [lang]);
  const value = useMemo<Ctx>(() => ({ lang, hindi: lang === 'hi', setLang, t: (s, v) => tr(lang, s, v), line: lang === 'hi' ? lineHi : asIs, reason: lang === 'hi' ? hindiReason : asIs }), [lang, setLang]);
  return <LangCtx.Provider value={value}><UiWords.Provider value={lang === 'hi' ? sayHi : sayEn}>{children}</UiWords.Provider></LangCtx.Provider>;
}
export function Fill({ text, n }: { text: string; n: React.ReactNode }) {
  const [before, after = ''] = text.split('{n}');
  return <>{before}{n}{after}</>;
}
export const useLang = () => useContext(LangCtx);
export const useT = () => useContext(LangCtx).t;
/** "Avatar for Retailers" with the company's own word for a retailer. */
export function useShopAppTitle() {
  const { t, hindi } = useLang(), word = useWord(), own = word('Retailer');
  const title = t('Avatar for Retailers');
  return hindi ? (own === 'Retailer' ? title : title.replace('रिटेलर', own)) : word(title);
}

export function LangSwitch({ light = false }: { light?: boolean }) {
  const { hindi, setLang } = useLang();
  return (
    <button type="button" onClick={() => setLang(hindi ? 'en' : 'hi')} aria-label={hindi ? 'Show in English' : 'हिंदी में दिखाएँ'}
      className={`grid h-10 min-w-10 shrink-0 place-items-center rounded-full px-2 text-[13px] font-bold ${light ? 'bg-white/15 text-white' : 'bg-[var(--surface-3)] text-[var(--text-2)]'}`}>
      {hindi ? 'EN' : 'हिं'}
    </button>
  );
}
