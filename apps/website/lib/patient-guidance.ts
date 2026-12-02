export type Guidance = { en: string; hi: string; body: string; bodyHi: string };
export const visitGuidance: Guidance[] = [
  {
    en: 'Your appointment',
    hi: 'आपका अपॉइंटमेंट',
    body: 'Keep your confirmation and booking reference handy. Use the date, time and arrival instructions shown in your confirmed appointment.',
    bodyHi: 'अपनी पुष्टि और बुकिंग संख्या साथ रखें। पुष्ट अपॉइंटमेंट में दी गई तारीख, समय और आने के निर्देश देखें।',
  },
  {
    en: 'What to bring',
    hi: 'क्या साथ लाएँ',
    body: 'Bring relevant previous prescriptions, reports and a list of current medicines. Tell your clinician about allergies and ask reception about any visit-specific requirements.',
    bodyHi:
      'संबंधित पुराने पर्चे, रिपोर्ट और वर्तमान दवाओं की सूची लाएँ। चिकित्सक को एलर्जी की जानकारी दें और मुलाकात के लिए विशेष आवश्यकताओं के बारे में रिसेप्शन से पूछें।',
  },
  {
    en: 'Support during your visit',
    hi: 'मुलाकात के दौरान सहायता',
    body: 'If you need a caregiver, language assistance or help getting around, speak with reception before your visit so you can discuss the arrangements you need.',
    bodyHi:
      'यदि देखभाल करने वाले व्यक्ति, भाषा या आने-जाने में सहायता चाहिए, तो मुलाकात से पहले रिसेप्शन से अपनी आवश्यकताओं पर बात करें।',
  },
  {
    en: 'Payments and receipts',
    hi: 'भुगतान और रसीद',
    body: 'Review the charges shown for your appointment and keep your receipt. If a payment is delayed or its status is unclear, check your booking before trying again.',
    bodyHi:
      'अपॉइंटमेंट में दिखाए गए शुल्क जाँचें और रसीद रखें। भुगतान में देरी हो या स्थिति स्पष्ट न हो, तो दोबारा प्रयास से पहले बुकिंग जाँचें।',
  },
  {
    en: 'Your documents',
    hi: 'आपके दस्तावेज़',
    body: 'Use your authorised patient account to see documents released to you. For questions about your care, speak with your clinical team.',
    bodyHi:
      'आपके लिए जारी दस्तावेज़ देखने के लिए अपने अधिकृत रोगी खाते का उपयोग करें। देखभाल से जुड़े प्रश्न अपनी चिकित्सा टीम से पूछें।',
  },
  {
    en: 'Changes to your appointment',
    hi: 'अपॉइंटमेंट में बदलाव',
    body: 'Open Manage booking with your verified account to see available options. Review any cancellation deduction and refund amount before confirming a cancellation.',
    bodyHi: 'उपलब्ध विकल्प देखने के लिए सत्यापित खाते से बुकिंग प्रबंधन खोलें। रद्द करने से पहले कटौती और धनवापसी की राशि जाँचें।',
  },
];
export const bookingGuidance: Guidance[] = [
  {
    en: 'Choose a doctor and time',
    hi: 'चिकित्सक और समय चुनें',
    body: 'Choose an eligible doctor, an available date and a time slot. Review the consultation fee shown for that appointment.',
    bodyHi: 'उपलब्ध चिकित्सक, तारीख और समय चुनें। उस अपॉइंटमेंट का दिखाया गया परामर्श शुल्क जाँचें।',
  },
  {
    en: 'Verify and enter patient details',
    hi: 'सत्यापन और रोगी का विवरण',
    body: 'Complete mobile verification and the required patient details. Use the appropriate patient or dependent option; check the information before continuing.',
    bodyHi:
      'मोबाइल का सत्यापन करें और रोगी का आवश्यक विवरण भरें। उपयुक्त रोगी या आश्रित विकल्प चुनें और आगे बढ़ने से पहले जानकारी जाँचें।',
  },
  {
    en: 'Review and reserve',
    hi: 'जाँचें और आरक्षित करें',
    body: 'Review the doctor, time, patient, charges and applicable policies. Choose an available payment method and complete the steps shown. A payment attempt alone is not a booking confirmation.',
    bodyHi:
      'चिकित्सक, समय, रोगी, शुल्क और लागू नीतियाँ जाँचें। उपलब्ध भुगतान तरीका चुनें और दिए चरण पूरे करें। केवल भुगतान का प्रयास बुकिंग की पुष्टि नहीं है।',
  },
  {
    en: 'Keep your confirmation',
    hi: 'पुष्टि सँभालकर रखें',
    body: 'Rely on the confirmed status shown by the hospital system. Save the booking reference and receipt. Manage booking shows eligible changes, cancellation and payment or refund status.',
    bodyHi:
      'अस्पताल की प्रणाली में दिखाई गई पुष्ट स्थिति पर भरोसा करें। बुकिंग संख्या और रसीद सँभालें। बुकिंग प्रबंधन में उपलब्ध बदलाव, रद्दीकरण, भुगतान और धनवापसी की स्थिति देखें।',
  },
];
export const patientQuestions = [
  {
    group: ['Appointments', 'अपॉइंटमेंट'],
    q: ['How can I book an appointment?', 'अपॉइंटमेंट कैसे बुक करें?'],
    a: [
      'Choose a published doctor and available time, verify your mobile, then review your details and the booking policies. A booking is confirmed only when the hospital system shows it as confirmed.',
      'प्रकाशित चिकित्सक और उपलब्ध समय चुनें, मोबाइल का सत्यापन करें, फिर विवरण और बुकिंग की नीतियाँ पढ़ें। अपॉइंटमेंट की पुष्टि तभी मानें जब अस्पताल की प्रणाली में वह पुष्ट दिखाई दे।',
    ],
  },
  {
    group: ['Booking management', 'बुकिंग प्रबंधन'],
    q: ['Can I change or cancel my appointment?', 'क्या मैं अपॉइंटमेंट बदल या रद्द कर सकता हूँ?'],
    a: [
      'Open Manage booking with your verified account. Review the available options and cancellation quote. Contact reception if the change you need is not available online.',
      'अपने सत्यापित खाते से बुकिंग प्रबंधन खोलें। उपलब्ध विकल्प और रद्दीकरण का विवरण देखें। आवश्यक बदलाव ऑनलाइन उपलब्ध न हो तो रिसेप्शन से संपर्क करें।',
    ],
  },
  {
    group: ['Patient records', 'रोगी रिकॉर्ड'],
    q: ['Where can I see my records?', 'मेरे रिकॉर्ड कहाँ मिलेंगे?'],
    a: [
      'Your patient portal shows information released to your authorised account, including prescriptions, documents and billing records. Internal clinical notes are not automatically released.',
      'रोगी पोर्टल में आपके अधिकृत खाते के लिए जारी पर्चे, दस्तावेज़ और बिल उपलब्ध होते हैं। आंतरिक चिकित्सा नोट अपने आप साझा नहीं होते।',
    ],
  },
  {
    group: ['Urgent help', 'तत्काल सहायता'],
    q: ['Is online booking an emergency service?', 'क्या ऑनलाइन बुकिंग आपातकालीन सेवा है?'],
    a: [
      'For an emergency, contact local emergency services or seek urgent care. Do not wait for an appointment confirmation or callback.',
      'आपात स्थिति में स्थानीय आपात सेवा से संपर्क करें या तत्काल चिकित्सा सहायता लें। अपॉइंटमेंट की पुष्टि या कॉलबैक की प्रतीक्षा न करें।',
    ],
  },
  {
    group: ['Consultation', 'परामर्श'],
    q: ['Where can I check consultation fees and timings?', 'परामर्श शुल्क और समय कहाँ देखें?'],
    a: [
      'Check the eligible doctor profile and the details shown when booking. Reception can help with consultation and visit enquiries.',
      'उपलब्ध चिकित्सक का परिचय और बुकिंग में दिखाए गए विवरण देखें। परामर्श और मुलाकात की जानकारी के लिए रिसेप्शन से पूछें।',
    ],
  },
  {
    group: ['Payments and refunds', 'भुगतान और धनवापसी'],
    q: ['How much will be refunded if I cancel?', 'रद्द करने पर कितनी धनवापसी होगी?'],
    a: [
      'Manage booking shows the applicable cancellation eligibility, deduction and refund quote before confirmation. Review the current policy and the amount calculated for your booking.',
      'बुकिंग प्रबंधन में पुष्टि से पहले रद्द करने की पात्रता, कटौती और धनवापसी का विवरण दिखता है। वर्तमान नीति और आपकी बुकिंग के लिए गणना की गई राशि जाँचें।',
    ],
  },
  {
    group: ['Visiting and support', 'मुलाकात और सहायता'],
    q: ['What should I bring to my visit?', 'मुलाकात के लिए क्या लाना चाहिए?'],
    a: [
      'Keep your confirmation and relevant previous prescriptions or reports with you. Ask reception about any particular requirements for your appointment.',
      'अपनी पुष्टि और संबंधित पुराने पर्चे या रिपोर्ट साथ रखें। अपॉइंटमेंट की किसी विशेष आवश्यकता के बारे में रिसेप्शन से पूछें।',
    ],
  },
];
