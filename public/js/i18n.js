'use strict';

// ═══════════════════════════════════════════════════════════════════════════
// Language: English (default) or Hindi. Strings are keyed by their English text.
// In Hindi, any text on the page that exactly matches a key is swapped as it
// appears (so static labels and buttons need no markup), and code wraps strings
// with variables in t('… {name} …', { name }). Changing language reloads the page.
// ═══════════════════════════════════════════════════════════════════════════
window.I18N = (function () {
  const KEY = 'cg_lang';
  let lang = 'en';
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'hi' || saved === 'en') lang = saved;
    else if ((navigator.language || '').toLowerCase().startsWith('hi')) lang = 'hi';
  } catch (_) { /* private mode */ }

  const HI = {
    // ── Shell ──
    'Back': 'वापस', 'Settings': 'सेटिंग्स', 'Sign in': 'साइन इन', 'Sign out': 'साइन आउट', 'Delete account': 'अकाउंट हटाएँ',
    'Friends and leaderboard': 'दोस्त और लीडरबोर्ड', 'Close': 'बंद करें', 'Your stats': 'आपके आँकड़े', 'Stats': 'आँकड़े',
    // ── Welcome ──
    "Who's playing?": 'कौन खेल रहा है?', 'Pick a name and a character. Friends will see them at the table.': 'एक नाम और किरदार चुनें। दोस्त इन्हें टेबल पर देखेंगे।',
    'Your name': 'आपका नाम', 'What should friends call you?': 'दोस्त आपको क्या कहें?', 'Character': 'किरदार', 'Continue': 'आगे बढ़ें', 'Save': 'सहेजें',
    "Add a name so friends know who's who.": 'नाम लिखें ताकि दोस्त आपको पहचानें।', 'Have an account?': 'अकाउंट है?',
    // ── Home ──
    'Ready to play?': 'खेलने के लिए तैयार?', 'Start a table for friends, practise against the AI, or join a table with a code.': 'दोस्तों के लिए टेबल बनाएँ, AI के साथ अभ्यास करें, या कोड से किसी टेबल पर जुड़ें।',
    'Play with friends': 'दोस्तों के साथ खेलें', 'Start a table and share the link': 'टेबल बनाएँ और लिंक भेजें', 'Practise with AI': 'AI के साथ अभ्यास',
    'Learn a game at your own pace': 'अपनी रफ़्तार से खेल सीखें', 'Join a table': 'टेबल पर जुड़ें', 'Code': 'कोड', 'Join': 'जुड़ें', 'Watch a table instead': 'या कोई टेबल देखें',
    // ── Games & setup ──
    'Choose a game': 'खेल चुनें', 'How to play': 'कैसे खेलें', 'Watch a demo game': 'डेमो खेल देखें', 'Learn with a tutorial': 'ट्यूटोरियल से सीखें',
    'Players': 'खिलाड़ी', 'Match length': 'मैच की लंबाई', 'Rounds': 'राउंड', 'Deals': 'बाज़ियाँ', 'Play to': 'कितने अंक तक', 'AI players': 'AI खिलाड़ी',
    'Short': 'छोटा', 'Standard': 'सामान्य', 'Long': 'लंबा', 'No limit': 'कोई सीमा नहीं',
    'Start practice': 'अभ्यास शुरू करें', 'Create table': 'टेबल बनाएँ', 'Start': 'शुरू', 'Time per turn': 'हर चाल का समय',
    '4 players, in pairs': '4 खिलाड़ी, जोड़ियों में', '2 to 6 players': '2 से 6 खिलाड़ी', '3 players': '3 खिलाड़ी', '4 players': '4 खिलाड़ी',
    'Easy': 'आसान', 'Medium': 'मध्यम', 'Advanced': 'कठिन',
    // ── Join & lobby ──
    "You're invited": 'आपको बुलाया गया है', 'Take a seat': 'सीट लें', 'Watch instead': 'देखें', 'Start your own table': 'अपनी टेबल बनाएँ',
    'Your table': 'आपकी टेबल', 'Leave table': 'टेबल छोड़ें', 'Invite players': 'खिलाड़ियों को बुलाएँ', 'Anyone with the link can take an open seat.': 'लिंक वाला कोई भी खाली सीट ले सकता है।',
    'Copy link': 'लिंक कॉपी करें', 'QR code': 'QR कोड', 'Share': 'शेयर', 'Friends': 'दोस्त', 'Fill seats with AI': 'खाली सीटों पर AI', 'Start game': 'खेल शुरू करें',
    'Open seat': 'खाली सीट', 'Table code': 'टेबल कोड',
    // ── Table ──
    'Scores': 'स्कोर', 'Last moves': 'पिछली चालें', 'Moves will appear here.': 'चालें यहाँ दिखेंगी।', 'Watching': 'देख रहे हैं', 'Reconnecting…': 'फिर से जुड़ रहे हैं…',
    'Tip: tap a player to send them a reaction.': 'सुझाव: किसी खिलाड़ी को टैप करके प्रतिक्रिया भेजें।',
    'You': 'आप', 'you': 'आप', 'Undo': 'वापस लें', 'Suggest a move': 'चाल सुझाएँ', 'Suggest': 'सुझाव',
    'Your bid': 'आपकी बोली', 'Your call': 'आपकी बोली', 'Call trump': 'ट्रंप चुनें', 'Choose trump': 'ट्रंप चुनें', 'No card fits': 'कोई पत्ता नहीं बैठता', 'Pass': 'पास',
    'Tap a card in your hand': 'अपने हाथ से एक पत्ता चुनें', 'Pass these three': 'ये तीन दें', 'Use the suggestion': 'सुझाव अपनाएँ',
    'None of your cards can go on the layout right now.': 'अभी आपका कोई पत्ता टेबल पर नहीं लग सकता।',
    'You need 5 tricks this deal. Five more cards come after you call.': 'इस बाज़ी में आपको 5 हाथ चाहिए। ट्रंप चुनने के बाद पाँच और पत्ते आएँगे।',
    'Waiting for everyone to pass…': 'सबके पत्ते देने का इंतज़ार…', 'Adding up the bids…': 'बोलियाँ जोड़ी जा रही हैं…',
    'You need 5: call trump from your first five cards': 'आपको 5 चाहिए: पहले पाँच पत्तों से ट्रंप चुनें',
    'You take the trick': 'हाथ आपका', 'Match over': 'मैच ख़त्म', 'Your turn': 'आपकी बारी', "Dummy's turn": 'डमी की बारी',
    'No card fits: passing…': 'कोई पत्ता नहीं बैठता: पास…', 'No card fits: pass': 'कोई पत्ता नहीं बैठता: पास करें',
    'Your turn: start with the 7 of Hearts': 'आपकी बारी: पान की सत्ती से शुरू करें', 'Your turn: tap a highlighted card': 'आपकी बारी: चमकता पत्ता चुनें',
    'Round': 'राउंड', 'Deal': 'बाज़ी', 'Hand': 'हाथ', 'of': 'में से',
    'Spades': 'हुकुम', 'Hearts': 'पान', 'Diamonds': 'ईंट', 'Clubs': 'चिड़ी', 'Joker': 'जोकर',
    'Cabo!': 'काबो!', 'Deck': 'गड्डी', 'Face up': 'खुला पत्ता', 'Dealer': 'बाँटने वाला', 'Passed': 'पास किया', 'Choosing': 'चुन रहे हैं', 'Declarer': 'डिक्लेयरर', 'Dummy': 'डमी',
    'Drew a card': 'पत्ता खींचा', 'Match': 'मैच', 'Trump': 'ट्रंप', 'trump': 'ट्रंप', 'Contract': 'कॉन्ट्रैक्ट', 'Auction': 'नीलामी',
    'Being chosen': 'चुना जा रहा है', 'After the bids': 'बोली के बाद', 'Not set yet': 'अभी तय नहीं', 'Always': 'हमेशा', 'Broken': 'टूट चुका',
    'Not broken': 'नहीं टूटा', 'Being called': 'चुना जा रहा है', 'Called by {name}': '{name} ने चुना', '{name} needs {n}': '{name} को {n} चाहिए',
    '{suit} are trump': '{suit} ट्रंप है', 'Points': 'अंक',
    // ── Results ──
    'Next round': 'अगला राउंड', 'Next deal': 'अगली बाज़ी', 'Next hand': 'अगला हाथ', 'Dealing…': 'पत्ते बँट रहे हैं…', 'Round over': 'राउंड ख़त्म',
    'You won!': 'आप जीत गए!', "It's a draw": 'बराबरी', 'Play again': 'फिर खेलें', 'Play again, swap partners': 'फिर खेलें, साथी बदलकर', 'Back to home': 'होम पर जाएँ',
    'Replay this deal': 'यह बाज़ी दोबारा देखें', 'Replay last deal': 'पिछली बाज़ी दोबारा देखें',
    // ── Rules sheet ──
    'How to play {game}': '{game} कैसे खेलें', 'Goal': 'लक्ष्य', 'Winning': 'जीत', 'Fine print': 'बारीकियाँ', 'How a round works': 'राउंड कैसे चलता है', 'How a deal works': 'बाज़ी कैसे चलती है', 'How a hand works': 'हाथ कैसे चलता है',
    // ── Settings ──
    'Sound': 'आवाज़', 'Card sounds': 'पत्तों की आवाज़', 'Background music': 'पृष्ठभूमि संगीत', 'Vibrate on your turn': 'आपकी बारी पर वाइब्रेट', 'Table': 'टेबल', 'Felt': 'टेबल का रंग',
    'Card back': 'पत्ते की पीठ', 'Cards': 'पत्ते', 'Larger cards': 'बड़े पत्ते', 'Pass automatically in Badam Satti when nothing fits': 'बदाम सत्ती में कोई पत्ता न बैठे तो अपने-आप पास',
    'Four-colour suits': 'चार रंगों के सूट', '(blue diamonds, green clubs)': '(नीली ईंट, हरी चिड़ी)', 'Language': 'भाषा', 'Help': 'मदद',
    'Show first-play tips': 'पहली बार के सुझाव दिखाएँ', 'Show tips again': 'सुझाव फिर से दिखाएँ',
    // ── Coach & tutorial ──
    'Got it': 'समझ गया', 'Next': 'आगे', 'Skip tips': 'सुझाव छोड़ें', 'Tip': 'सुझाव', 'Tutorial': 'ट्यूटोरियल', 'Coach': 'कोच', 'End tutorial': 'ट्यूटोरियल ख़त्म करें',
    'Nothing to undo': 'वापस लेने को कुछ नहीं', 'Cancel': 'रद्द करें', 'Keep playing': 'खेलते रहें', 'Leave the table?': 'टेबल छोड़ें?',
    'This practice game ends when you leave.': 'छोड़ने पर यह अभ्यास खेल ख़त्म हो जाएगा।',
    'An AI player takes your seat so the others can keep playing.': 'आपकी सीट पर AI खिलाड़ी बैठेगा ताकि बाक़ी लोग खेलते रहें।',
    'Join your friend?': 'दोस्त के साथ जुड़ें?', "You'll leave this game, and an AI player takes your seat.": 'आप यह खेल छोड़ देंगे, और आपकी सीट पर AI खिलाड़ी बैठेगा।', 'Join friend': 'दोस्त से जुड़ें', 'Move taken back': 'चाल वापस ली गई',
    // ── Stats ──
    'Matches': 'मैच', 'Wins': 'जीत', 'Win rate': 'जीत दर', 'Best streak': 'सबसे लंबी जीत-लड़ी', 'By game': 'खेल के अनुसार', 'Achievements': 'उपलब्धियाँ',
    'Recent matches': 'हाल के मैच', 'Won': 'जीते', 'Lost': 'हारे', 'Practice': 'अभ्यास', 'With friends': 'दोस्तों के साथ', 'No matches yet': 'अभी कोई मैच नहीं',
    'Play a match and your record shows up here.': 'एक मैच खेलें और आपका रिकॉर्ड यहाँ दिखेगा।', 'Reset stats': 'आँकड़े मिटाएँ', 'Locked': 'बंद', 'Unlocked': 'खुली',
    'Achievement unlocked': 'उपलब्धि मिली', 'Stats are kept on this device.': 'आँकड़े इसी डिवाइस पर रखे जाते हैं।',
    // ── Replay ──
    'Replay': 'रीप्ले', 'Start of the deal': 'बाज़ी की शुरुआत', 'Your hand': 'आपका हाथ', 'Previous': 'पिछला', 'Play': 'चलाएँ', 'Pause': 'रोकें',
    // ── Game names ──
    'Judgement': 'जजमेंट', 'Dehla Pakad': 'दहला पकड़', 'Badam Satti': 'बदाम सत्ती', 'Teen Do Paanch': 'तीन दो पाँच', 'Cabo': 'काबो', 'Bridge': 'ब्रिज',
    // ── Templates ──
    '{name} is thinking…': '{name} सोच रहे हैं…', '{name} is bidding…': '{name} बोली लगा रहे हैं…', '{name} is calling trump…': '{name} ट्रंप चुन रहे हैं…',
    '{name} is choosing trump…': '{name} ट्रंप चुन रहे हैं…', 'Give {name} any card': '{name} को कोई भी पत्ता दें',
    '{name} is choosing a card to give {to}…': '{name}, {to} को देने के लिए पत्ता चुन रहे हैं…', 'Draw a card from {name}': '{name} से एक पत्ता खींचें',
    '{name} is drawing a card from {to}…': '{name}, {to} से पत्ता खींच रहे हैं…', '{name} takes the trick': 'हाथ {name} का', '{word} over': '{word} ख़त्म',
    '{name} is playing…': '{name} चल रहे हैं…', '{name} is playing your cards…': '{name} आपके पत्ते चल रहे हैं…', '{name} is playing from the dummy…': '{name} डमी से चल रहे हैं…',
    '{who}: lead the 2 of Clubs': '{who}: चिड़ी की दुक्की चलें', '{who}: lead any card': '{who}: कोई भी पत्ता चलें', '{who}: follow {suit}': '{who}: {suit} ही चलें',
    '{who}: no {suit}, play any card': '{who}: {suit} नहीं है, कोई भी पत्ता चलें', 'Pick three cards to pass to {name}': '{name} को देने के लिए तीन पत्ते चुनें',
    'Give {name} a card': '{name} को एक पत्ता दें', 'Give {card}': '{card} दें', 'Next {word}': 'अगला {word}', 'Waiting for others ({n} of {m})': 'बाक़ी खिलाड़ियों का इंतज़ार ({m} में से {n})',
    'Hi {name}, ready to play?': 'नमस्ते {name}, खेलने के लिए तैयार?', '{word} {n} of {total}': '{word} {n} / {total}',
    'Their cards are shuffled face down: pick any one. It\'s luck of the draw.': 'उनके पत्ते उल्टे फेंटे गए हैं: कोई भी एक चुनें। यह क़िस्मत का खेल है।',
    'You drew the {card}. Now give {name} any card from your hand: your weakest, usually.': 'आपने {card} खींचा। अब {name} को अपने हाथ से कोई भी पत्ता दें: आमतौर पर सबसे कमज़ोर।',
    'Suggested: {move}': 'सुझाव: {move}', 'play the {card}': '{card} चलें', 'bid {bid}': '{bid} की बोली', 'call {suit} trump': '{suit} ट्रंप चुनें',
  };

  function t(en, vars) {
    let s = lang === 'hi' && Object.prototype.hasOwnProperty.call(HI, en) ? HI[en] : en;
    if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : m));
    return s;
  }

  // Swap matching text nodes and attributes as content appears.
  const ATTRS = ['placeholder', 'aria-label', 'title'];
  function translateNode(node) {
    if (node.nodeType === 3) {
      const raw = node.nodeValue;
      const key = raw.trim();
      if (key && Object.prototype.hasOwnProperty.call(HI, key)) node.nodeValue = raw.replace(key, HI[key]);
      return;
    }
    if (node.nodeType !== 1 || node.tagName === 'SCRIPT' || node.tagName === 'STYLE' || node.tagName === 'svg') return;
    for (const a of ATTRS) {
      const v = node.getAttribute(a);
      if (v && Object.prototype.hasOwnProperty.call(HI, v)) node.setAttribute(a, HI[v]);
    }
    for (const child of node.childNodes) translateNode(child);
  }
  function watch() {
    if (lang !== 'hi') return;
    document.documentElement.lang = 'hi';
    translateNode(document.body);
    new MutationObserver((list) => {
      for (const m of list) {
        if (m.type === 'characterData') translateNode(m.target);
        else for (const n of m.addedNodes) translateNode(n);
      }
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  function setLang(next) {
    try { localStorage.setItem(KEY, next); } catch (_) { /* private mode */ }
    location.reload();
  }

  // ── How to play, in Hindi ──
  const RULES_HI = {
    judgement: {
      summary: 'दो-दो की दो टीमें। बोली लगाएँ कि आपकी टीम कितने हाथ बनाएगी, ऊँची बोली वाली टीम ट्रंप चुनती है, फिर अपना लक्ष्य पूरा करें।',
      goal: 'दूसरी टीम से ज़्यादा राउंड जीतें। जो टीम पहले अपना लक्ष्य पूरा करे, वह राउंड जीतती है।',
      steps: [
        'साथी आमने-सामने बैठते हैं। सबको 13 पत्ते मिलते हैं।',
        '<strong>बोली।</strong> हर खिलाड़ी 6 से 13 के बीच बोलता है कि उसकी टीम 13 में से कितने हाथ बनाएगी।',
        '<strong>ट्रंप।</strong> साथियों की बोलियाँ जोड़ी जाती हैं। जिस टीम का जोड़ ज़्यादा हो, उसका ऊँची बोली वाला खिलाड़ी ट्रंप चुनता है।',
        '<strong>लक्ष्य।</strong> बोली जीतने वाली टीम को अपनी ऊँची बोली जितने हाथ बनाने हैं (जोड़ नहीं)। दूसरी टीम को बाक़ी: 14 में से वह संख्या घटाकर।',
        '<strong>खेल।</strong> ट्रंप चुनने वाला पहले चलता है। हो सके तो वही रंग चलें; न हो तो कुछ भी, ट्रंप भी।',
        '<strong>हाथ।</strong> सबसे ऊँचा ट्रंप हाथ जीतता है; ट्रंप न हो तो चले गए रंग का सबसे ऊँचा पत्ता। जीतने वाला अगली चाल चलता है।',
        'जैसे ही कोई टीम अपना लक्ष्य पूरा करे, राउंड ख़त्म।',
      ],
      winning: 'आधे से ज़्यादा राउंड जीतें (जैसे 7 में से 4) और मैच आपका।',
      details: ['बराबर जोड़ पर, उस राउंड में पहले बोलने वाले खिलाड़ी की टीम जीतती है।', 'साथियों की बोली बराबर हो तो बाद में बोलने वाला ट्रंप चुनता है।', 'समय ख़त्म? बोली 6, ट्रंप हुकुम, और आपकी ओर से पत्ता चल दिया जाता है।'],
    },
    dehla: {
      summary: 'दो-दो की दो टीमें, कोई बोली नहीं। उन हाथों को जीतें जिनमें चारों दहले (10) हों।',
      goal: 'चार में से कम से कम तीन दहले पकड़कर राउंड जीतें।',
      steps: [
        'साथी आमने-सामने बैठते हैं। सबको 13 पत्ते मिलते हैं।',
        'बाँटने वाले के दाएँ बैठा खिलाड़ी पहले चलता है। हो सके तो वही रंग चलें।',
        '<strong>ट्रंप बीच में बनता है।</strong> शुरू में कोई ट्रंप नहीं। पहली बार जब कोई रंग न चल सके, जो रंग वह चलता है वही ट्रंप बन जाता है।',
        'उसी हाथ में कोई और भी रंग न चल पाए और अलग रंग डाले, तो उसका रंग ट्रंप बनता है।',
        'सबसे ऊँचा ट्रंप हाथ जीतता है; ट्रंप न हो तो चले गए रंग का सबसे ऊँचा पत्ता। जीतने वाला अगली चाल चलता है।',
        'हाथ में आए दहले उसे जीतने वाली टीम के।',
      ],
      winning: '3 या 4 दहले पकड़कर राउंड जीतें (2–2 बराबरी)। सबसे ज़्यादा राउंड जीतने वाली टीम मैच जीतती है।',
      details: ['समय ख़त्म? आपकी ओर से पत्ता चल दिया जाता है।'],
    },
    badam: {
      summary: 'सत्ती का खेल, 2 से 6 खिलाड़ी। चारों रंगों को उनकी सत्ती से आगे-पीछे बढ़ाएँ और सबसे पहले अपने पत्ते ख़त्म करें।',
      goal: 'तय बाज़ियों के बाद सबसे कम दंड अंक रखें।',
      steps: [
        'पूरी गड्डी बँट जाती है (किसी के पास एक पत्ता ज़्यादा हो सकता है)।',
        'जिसके पास <strong>पान की सत्ती</strong> है, वह उसी से शुरू करता है।',
        'अपनी बारी में ऐसा एक पत्ता चलें जो बैठे: <strong>कोई भी सत्ती</strong> (वह रंग खुल जाता है), या किसी खुले रंग की <strong>पंक्ति के सिरे के ठीक ऊपर या नीचे</strong> का पत्ता: ऊपर 8, 9, 10, J, Q, K और नीचे 6, 5, 4, 3, 2, A।',
        'टेबल पर हर पंक्ति के दोनों सिरों के बड़े, सुनहरे घेरे वाले पत्ते ही मायने रखते हैं: नया पत्ता इन्हीं के पास लगता है।',
        'चल सकते हैं तो चलना ज़रूरी है। कुछ न बैठे तो पास।',
        'जैसे ही कोई अपना आख़िरी पत्ता चले, बाज़ी ख़त्म।',
      ],
      winning: 'बाक़ी सबके हाथ में बचे पत्ते गिने जाते हैं: A = 1, 2–10 अंक जितने, J = 11, Q = 12, K = 13। आख़िरी बाज़ी के बाद सबसे कम कुल वाला जीतता है।',
      details: ['दूसरों के काम का पत्ता (सत्ती या अगला पत्ता) रोककर रखना उन्हें धीमा करता है, पर अंत में उसके साथ फँसें नहीं।', 'समय ख़त्म? आपकी ओर से पत्ता चल दिया जाता है (या पास)।'],
    },
    teendopaanch: {
      summary: 'तीन खिलाड़ी, दस-दस पत्ते, और सबका एक लक्ष्य: 5, 3 या 2 हाथ। अपना लक्ष्य पार करें तो पीछे रह गए खिलाड़ी से बिना देखे पत्ते खींचें और अपना सबसे कमज़ोर पत्ता लौटाएँ।',
      goal: 'तय बाज़ियों के बाद सबसे ज़्यादा कुल (लक्ष्य से ऊपर के हाथ) रखें।',
      steps: [
        'गड्डी में 30 पत्ते: हुकुम और पान में 7 से A, चिड़ी और ईंट में 8 से A।',
        '<strong>लक्ष्य।</strong> बाँटने वाले के बाद वाले को <strong>5</strong> हाथ चाहिए, उसके बाद वाले को <strong>3</strong>, और बाँटने वाले को <strong>2</strong>। यह बाँटने के साथ घूमता है।',
        '<strong>ट्रंप।</strong> सबको पाँच पत्ते मिलते हैं; जिसे 5 चाहिए वह अपने पत्ते देखकर ट्रंप चुनता है। फिर पाँच और पत्ते।',
        '<strong>खींचना।</strong> दूसरी बाज़ी से, जितने हाथ से किसी ने अपना लक्ष्य पार किया, उतनी बार वह पीछे रहे खिलाड़ी से खींचता है। सामने वाले के पत्ते उल्टे फेंटे जाते हैं और खींचने वाला <strong>बिना देखे एक पत्ता</strong> लेता है (क़िस्मत), फिर <strong>अपनी पसंद का कोई भी पत्ता</strong> लौटाता है।',
        '<strong>खेल।</strong> ट्रंप चुनने वाला पहले चलता है। हो सके तो वही रंग चलें; न हो तो कुछ भी। सबसे ऊँचा ट्रंप जीतता है, नहीं तो चले गए रंग का सबसे ऊँचा पत्ता।',
      ],
      winning: 'हर बाज़ी में बनाए हाथ में से लक्ष्य घटाकर जुड़ता है (5 के लक्ष्य पर 6 हाथ = +1)। आख़िरी बाज़ी के बाद सबसे ज़्यादा कुल वाला जीतता है।',
      details: ['तीन, छह या नौ बाज़ियाँ, ताकि सब बराबर बार बाँटें।', 'किस पत्ते का लेन-देन हुआ, यह सिर्फ़ वे दो खिलाड़ी देखते हैं।', 'समय ख़त्म? ट्रंप, खिंचाई या पत्ता आपकी ओर से चुन लिया जाता है।'],
    },
    cabo: {
      summary: '2 से 6 खिलाड़ी। पत्ते फेंककर अपने हाथ का जोड़ घटाएँ, फिर जब लगे कि आपका सबसे कम है, काबो बोलें।',
      goal: 'जब कोई लक्ष्य (सामान्य खेल में 100) तक पहुँचे, तब सबसे कम अंक रखें।',
      steps: [
        'सबको 5 पत्ते मिलते हैं। गड्डी में दो जोकर हैं। अंक: A = 1, 2–10 अंक जितने, J, Q, K = 10, जोकर 0।',
        '<strong>अपनी बारी: फेंकें, फिर उठाएँ।</strong> एक पत्ता, एक <strong>सेट</strong> (एक ही अंक के दो या ज़्यादा), या एक <strong>रन</strong> (एक रंग में लगातार तीन या ज़्यादा; A नीचे) फेंकें। जोकर 0 का है और सिर्फ़ अकेला फेंका जा सकता है, सेट या रन में नहीं।',
        'फिर एक पत्ता उठाएँ: गड्डी का ऊपरी पत्ता, या पिछले खिलाड़ी के अभी फेंके पत्तों में से एक (सेट का कोई भी, रन का सिरे वाला)।',
        '<strong>काबो बोलें!</strong> चाल चलने की जगह, जब आपके हाथ का जोड़ <strong>9 या कम</strong> हो। सब अपने पत्ते दिखाते हैं।',
      ],
      winning: 'अगर बाक़ी सबका जोड़ ज़्यादा है, आपको 0 और बाक़ी सबको अपने हाथ के अंक। अगर कोई बराबर या कम निकला, आपको अपना जोड़ और 30, सबसे कम वाले को 0, बाक़ी को अपने अंक।',
      details: ['फेंके गए पत्तों से उठाया पत्ता सबको दिखता है, और AI खिलाड़ी उसे याद रखते हैं।', 'गड्डी ख़त्म हो तो पुराने फेंके पत्ते फेंटकर नई गड्डी बनती है।', 'समय ख़त्म? आपकी ओर से चाल चल दी जाती है।'],
    },
    spades: {
      summary: 'दो-दो की दो टीमें। हुकुम हमेशा ट्रंप। हर खिलाड़ी बोलता है कि कितने हाथ बनाएगा, और टीम को कुल बोली पूरी करनी है।',
      goal: 'लक्ष्य अंक (सामान्य खेल में 300) तक सबसे पहले पहुँचें।',
      steps: [
        'साथी आमने-सामने बैठते हैं। सबको 13 पत्ते मिलते हैं।',
        '<strong>बोली।</strong> हर खिलाड़ी 1 से 13 के बीच बोलता है। साथियों की बोलियाँ मिलकर टीम का कॉन्ट्रैक्ट बनती हैं।',
        '<strong>निल।</strong> चाहें तो निल बोलें: वादा कि एक भी हाथ नहीं बनाएँगे। साथी की बोली अलग गिनी जाती है।',
        '<strong>खेल।</strong> बाँटने वाले के बाएँ वाला पहले चलता है। हो सके तो वही रंग चलें; न हो तो कुछ भी। हुकुम हर रंग को काटता है।',
        'हुकुम तब तक नहीं चल सकते जब तक वह <strong>टूट</strong> न जाए (किसी ने हुकुम से काटा हो), जब तक आपके पास सिर्फ़ हुकुम न हों।',
      ],
      winning: 'कॉन्ट्रैक्ट पूरा करें: बोले गए हर हाथ के 10 अंक, और हर अतिरिक्त हाथ (<em>बैग</em>) का 1। चूके तो हर बोले हाथ के 10 घटें। निल: एक भी हाथ न बने तो +100, बने तो −100। हर 10 बैग पर 100 अंक कटते हैं।',
      details: ['कोई टीम लक्ष्य तक पहुँचे तो खेल ख़त्म; दोनों पहुँचें तो ज़्यादा वाली जीतती है।', '−200 तक गिरने वाली टीम तुरंत हारती है।', 'निल बोलने वाले के बनाए हाथ टीम के बैग गिने जाते हैं।', 'समय ख़त्म? बोली या पत्ता आपकी ओर से चुन लिया जाता है।'],
    },
    hearts: {
      summary: 'हर खिलाड़ी अपने लिए। पान और हुकुम की बेगम लेने से बचें। सबसे कम अंक जीतता है।',
      goal: 'जब कोई लक्ष्य (सामान्य खेल में 100) तक पहुँचे, तब सबसे कम अंक रखें।',
      steps: [
        'सबको 13 पत्ते मिलते हैं। कोई ट्रंप नहीं।',
        '<strong>पत्ते देना।</strong> खेल से पहले 3 पत्ते दें: पहले बाएँ, फिर दाएँ, फिर सामने। हर चौथे हाथ में कोई लेन-देन नहीं।',
        '<strong>खेल।</strong> जिसके पास चिड़ी की दुक्की है, वह उसी से शुरू करता है। हो सके तो वही रंग चलें; न हो तो कुछ भी। चले गए रंग का सबसे ऊँचा पत्ता जीतता है।',
        'पहले हाथ में पान या हुकुम की बेगम नहीं, जब तक कोई और चारा न हो।',
        'पान तब तक नहीं चल सकते जब तक वह <strong>टूट</strong> न जाए (किसी ने दूसरे रंग पर पान डाला हो)।',
      ],
      winning: 'हर पान 1 अंक और हुकुम की बेगम 13। सब के सब ले लें (<em>चाँद पर निशाना</em>) तो आपकी जगह बाक़ी सबको 26 मिलते हैं।',
      details: ['खेल के अंत में सबसे कम अंक बराबर हों तो एक विजेता बनने तक खेल चलता है।', 'समय ख़त्म? पत्ते आपकी ओर से दिए या चले जाते हैं।'],
    },
    bridge: {
      summary: 'दो साझेदारियाँ। ट्रंप चुनने के हक़ के लिए बोली लगाएँ; फिर डिक्लेयरर अपना और साथी का हाथ (डमी, खुला) दोनों खेलता है।',
      goal: 'पूरे मैच (सामान्य खेल में 8 बाज़ियाँ) में सबसे ज़्यादा अंक बनाएँ।',
      steps: [
        'साथी आमने-सामने बैठते हैं। सबको 13 पत्ते। बाँटने वाला पहले बोलता है।',
        '<strong>नीलामी।</strong> हर बोली एक स्तर (1–7) और एक रंग (♣, ♦, ♥, ♠ या NT) है, या पास, डबल, रीडबल। हर बोली पिछली से ऊँची होनी चाहिए।',
        '3♥ की बोली का मतलब 9 हाथ (6 + 3), पान ट्रंप। लगातार तीन पास पर नीलामी ख़त्म।',
        '<strong>डिक्लेयरर।</strong> जीतने वाली टीम में जिसने आख़िरी रंग पहले बोला था, वह डिक्लेयरर। उसका साथी डमी।',
        '<strong>खेल।</strong> डिक्लेयरर के बाएँ वाला पहले चलता है। फिर डमी के पत्ते खुल जाते हैं और डिक्लेयरर उन्हें भी चलता है।',
      ],
      winning: 'कॉन्ट्रैक्ट पूरा करें तो अंक: ♣/♦ हर हाथ 20, ♥/♠ 30, NT पहले 40 फिर 30, और गेम, स्लैम व डबल के बोनस। चूके तो विरोधी अंक पाते हैं।',
      details: ['वल्नरेबिलिटी चार बाज़ियों के चक्र से चलती है।', 'चारों पास करें तो बाज़ी बिना अंक के रद्द।', 'आप डमी हैं तो आराम करें: साथी आपके पत्ते चलता है।', 'समय ख़त्म? आपकी बोली पास, और पत्ता आपकी ओर से चल दिया जाता है।'],
    },
  };
  if (lang === 'hi' && window.GAME_RULES) for (const g of Object.keys(RULES_HI)) window.GAME_RULES[g] = RULES_HI[g];

  return { lang, t, setLang, watch, has: (en) => Object.prototype.hasOwnProperty.call(HI, en) };
}());
window.t = window.I18N.t;
