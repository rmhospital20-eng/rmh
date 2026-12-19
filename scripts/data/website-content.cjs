'use strict';
// Public-field-only website documents built from what the owner's own documents support (printed letterhead, doctor
// identity notes) and from the repository's health-guide drafts. Nothing here states a fee, registration number,
// legal entity, outcome or capability beyond those sources. Used by scripts/import-website-drafts.cjs.
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { blankWebsiteDocument } = require('../../packages/types/website.ts');

const ROOT = path.resolve(__dirname, '../..');
const pair = (en, hi) => ({ en, hi });
const doc = (kind, slug, title, titleHi, summary, summaryHi, body, bodyHi, extra = {}) => ({
  ...blankWebsiteDocument(kind),
  slug,
  title,
  titleHi,
  summary,
  summaryHi,
  body,
  bodyHi,
  ...extra,
});

const confirm = pair(
  'Availability can change, so please confirm with reception before you travel.',
  'उपलब्धता बदल सकती है, इसलिए आने से पहले रिसेप्शन से पुष्टि कर लें।',
);

function facilityDocuments() {
  const facilities = doc(
    'page',
    'facilities',
    'Hospital facilities',
    'अस्पताल की सुविधाएँ',
    'ECG, lung function testing, oxygen support, nebulisation and 24-hour emergency service.',
    'ईसीजी, फेफड़ों की कार्यक्षमता की जाँच, ऑक्सीजन सहायता, नेबुलाइज़ेशन और 24 घंटे आपातकालीन सेवा।',
    `RM Hospital's outpatient and emergency facilities include ECG, pulmonary function testing (PFT), oxygen support and nebulisation, with emergency service available 24 hours.\n\n${confirm.en}`,
    `आरएम हॉस्पिटल की ओपीडी और आपातकालीन सुविधाओं में ईसीजी, पीएफटी (फेफड़ों की कार्यक्षमता की जाँच), ऑक्सीजन सहायता और नेबुलाइज़ेशन शामिल हैं, और आपातकालीन सेवा 24 घंटे उपलब्ध है।\n\n${confirm.hi}`,
    { displayOrder: 2 },
  );
  const card = (slug, en, hi, sumEn, sumHi, order) =>
    doc(
      'page',
      `facility-${slug}`,
      en,
      hi,
      sumEn,
      sumHi,
      `${sumEn}\n\n${confirm.en}`,
      `${sumHi}\n\n${confirm.hi}`,
      {
        displayOrder: order,
      },
    );
  return [
    facilities,
    card(
      'ecg',
      'ECG',
      'ईसीजी',
      'Electrocardiogram (ECG) to record the heart’s electrical activity, done on a doctor’s advice.',
      'हृदय की विद्युतीय गतिविधि दर्ज करने के लिए इलेक्ट्रोकार्डियोग्राम (ईसीजी), डॉक्टर की सलाह पर।',
      1,
    ),
    card(
      'pft',
      'Lung function test (PFT)',
      'फेफड़ों की कार्यक्षमता की जाँच (पीएफटी)',
      'Pulmonary function testing (PFT) to assess breathing, done on a doctor’s advice.',
      'साँस की स्थिति आँकने के लिए पल्मोनरी फ़ंक्शन टेस्ट (पीएफटी), डॉक्टर की सलाह पर।',
      2,
    ),
    card(
      'oxygen',
      'Oxygen support',
      'ऑक्सीजन सहायता',
      'Oxygen support for patients who need it under medical supervision.',
      'ज़रूरत पड़ने पर चिकित्सकीय निगरानी में ऑक्सीजन सहायता।',
      3,
    ),
    card(
      'nebuliser',
      'Nebulisation',
      'नेबुलाइज़ेशन',
      'Nebulisation for patients who need inhaled medicine under medical supervision.',
      'ज़रूरत पड़ने पर चिकित्सकीय निगरानी में इनहेल की जाने वाली दवा के लिए नेबुलाइज़ेशन।',
      4,
    ),
    card(
      'emergency',
      'Emergency service (24 hours)',
      'आपातकालीन सेवा (24 घंटे)',
      'Emergency service with life support is available 24 hours a day.',
      'लाइफ़ सपोर्ट के साथ आपातकालीन सेवा दिन के 24 घंटे उपलब्ध है।',
      5,
    ),
  ];
}

function serviceDocuments(generalMedicineDepartmentId) {
  const svc = (slug, en, hi, sumEn, sumHi, bodyEn, bodyHi, order, extra = {}) =>
    doc('service', slug, en, hi, sumEn, sumHi, bodyEn, bodyHi, { displayOrder: order, ...extra });
  return [
    svc(
      'general-medicine',
      'General medicine',
      'जनरल मेडिसिन',
      'Consultation with a general physician for everyday and long-term health concerns.',
      'रोज़मर्रा और लंबी बीमारियों के लिए जनरल फिज़िशियन से परामर्श।',
      'A general physician sees adults for everyday illnesses and long-term conditions such as diabetes, high blood pressure and thyroid problems, and for concerns involving the heart, breathing and chest, stomach, liver, kidney and nervous system.\n\nBring your previous reports and a list of the medicines you take. Book a consultation online or confirm timings with reception.',
      'जनरल फिज़िशियन वयस्कों को रोज़मर्रा की बीमारियों और मधुमेह, उच्च रक्तचाप तथा थायराइड जैसी लंबी बीमारियों के साथ-साथ हृदय, साँस और छाती, पेट, लिवर, किडनी और तंत्रिका तंत्र से जुड़ी समस्याओं के लिए देखते हैं।\n\nअपनी पुरानी रिपोर्ट और ली जा रही दवाओं की सूची साथ लाएँ। ऑनलाइन परामर्श बुक करें या समय की पुष्टि रिसेप्शन से करें।',
      1,
      generalMedicineDepartmentId ? { departmentId: generalMedicineDepartmentId } : {},
    ),
    svc(
      'geriatric-care',
      'Care for older adults',
      'बुज़ुर्गों की देखभाल',
      'Consultation focused on the health needs of older adults.',
      'बुज़ुर्ग मरीज़ों की स्वास्थ्य ज़रूरतों पर केंद्रित परामर्श।',
      'Consultation focused on the health needs of older adults, including long-term conditions. Family members or carers are welcome to come with the patient.\n\nBring previous reports and the medicines currently taken.',
      'बुज़ुर्ग मरीज़ों की स्वास्थ्य ज़रूरतों पर केंद्रित परामर्श, जिसमें लंबी बीमारियाँ भी शामिल हैं। परिवार के सदस्य या देखभाल करने वाले मरीज़ के साथ आ सकते हैं।\n\nपुरानी रिपोर्ट और ली जा रही दवाएँ साथ लाएँ।',
      2,
    ),
    svc(
      'emergency-care',
      'Emergency care',
      'आपातकालीन देखभाल',
      'Emergency service with life support is available 24 hours a day.',
      'लाइफ़ सपोर्ट के साथ आपातकालीन सेवा दिन के 24 घंटे उपलब्ध है।',
      'Emergency service with life support is available 24 hours a day.\n\nOnline booking is for planned visits. If someone is seriously ill or in danger, do not wait for an appointment: contact local emergency services or come to the hospital straight away.',
      'लाइफ़ सपोर्ट के साथ आपातकालीन सेवा दिन के 24 घंटे उपलब्ध है।\n\nऑनलाइन बुकिंग नियोजित मुलाकात के लिए है। यदि कोई गंभीर रूप से बीमार हो या ख़तरे में हो, तो अपॉइंटमेंट का इंतज़ार न करें: स्थानीय आपात सेवा से संपर्क करें या तुरंत अस्पताल आएँ।',
      3,
    ),
    svc(
      'ecg-and-lung-function-tests',
      'ECG and lung function tests',
      'ईसीजी और फेफड़ों की कार्यक्षमता की जाँच',
      'ECG and pulmonary function testing (PFT), done on a doctor’s advice.',
      'ईसीजी और पल्मोनरी फ़ंक्शन टेस्ट (पीएफटी), डॉक्टर की सलाह पर।',
      'Basic diagnostic tests, including ECG and pulmonary function testing (PFT), are done on a doctor’s advice.\n\nAsk reception about timings before you travel.',
      'ईसीजी और पल्मोनरी फ़ंक्शन टेस्ट (पीएफटी) सहित बुनियादी जाँचें डॉक्टर की सलाह पर की जाती हैं।\n\nआने से पहले समय के बारे में रिसेप्शन से पूछ लें।',
      4,
    ),
  ];
}

/** About page: only facts from the owner's documents and the press coverage in the media inventory. */
const aboutBody = () => ({
  en: [
    'RAJNISH MEMORIAL HOSPITAL is a hospital on Rauza Road in Sasaram, Rohtas, Bihar. It is led by its principal doctor and owner, Dr. Ambedkar Ranjan, and offers outpatient consultations and an emergency service that is available 24 hours a day.',
    '## Our mission',
    'To support informed healthcare decisions through respectful communication and clear information.',
    '## Our vision',
    'To make reliable hospital information and visit planning easier for people in Sasaram and Rohtas.',
    '## Our principal doctor',
    'Dr. Ambedkar Ranjan is the principal doctor and owner of the hospital. His qualifications are MBBS, MD (Medicine) and PGDGM, and he previously worked as a Senior Resident at the Trauma Centre, IMS, BHU.',
    '## What we offer',
    'You can consult a general physician for everyday and long-term conditions, and ask for care that is planned around the needs of older adults. ECG and lung function (PFT) tests, oxygen support and nebulisation are available on a doctor’s advice, and an emergency service with life support is open 24 hours a day.',
    '## How we care for patients',
    'Our patient-centred approach values questions, explanations you can understand and your privacy. Please ask your care team whenever instructions or next steps are unclear.',
    '## In the community',
    'Dr. Ambedkar Ranjan’s work has been covered in local news and radio. This includes news coverage from December 2022, an announcement of a memorial health camp on 26 March 2023 at Middle School, Amri, Agrer, a July 2023 report that names him among the doctors at an IMA Rohtas health camp at Sasaram divisional jail, and an Akashvani Sasaram announcement of a conversation about migraine awareness. You can read these on our Media & Community page.',
    '## Visit us',
    'The hospital is on Rauza Road in Sasaram, near Ishwar Chandra Vidyasagar School. Our Contact page has the address, phone number, WhatsApp, timings and a map. Online booking is for planned visits. In an emergency, contact local emergency services or come to the hospital straight away.',
  ].join('\n\n'),
  hi: [
    'रजनीश मेमोरियल हॉस्पिटल सासाराम, रोहतास, बिहार में रौज़ा रोड पर स्थित एक अस्पताल है। इसके प्रमुख चिकित्सक एवं स्वामी डॉ. अंबेडकर रंजन हैं। यहाँ ओपीडी परामर्श और दिन के 24 घंटे उपलब्ध आपातकालीन सेवा है।',
    '## हमारा उद्देश्य',
    'सम्मानपूर्ण संवाद और स्पष्ट जानकारी के माध्यम से स्वास्थ्य संबंधी सोच-समझकर लिए गए निर्णयों में सहयोग करना।',
    '## हमारी सोच',
    'सासाराम और रोहतास के लोगों के लिए अस्पताल की भरोसेमंद जानकारी और मुलाकात की योजना को आसान बनाना।',
    '## हमारे प्रमुख चिकित्सक',
    'डॉ. अंबेडकर रंजन अस्पताल के प्रमुख चिकित्सक एवं स्वामी हैं। उनकी योग्यताएँ एमबीबीएस, एमडी (मेडिसिन) और पीजीडीजीएम हैं, और वे पहले ट्रॉमा सेंटर, आईएमएस, बीएचयू में सीनियर रेज़िडेंट के रूप में कार्य कर चुके हैं।',
    '## हम क्या सुविधा देते हैं',
    'रोज़मर्रा और लंबी बीमारियों के लिए आप जनरल फिज़िशियन से परामर्श ले सकते हैं, और बुज़ुर्गों की ज़रूरतों को ध्यान में रखकर बनाई गई देखभाल माँग सकते हैं। डॉक्टर की सलाह पर ईसीजी और फेफड़ों की कार्यक्षमता (पीएफटी) की जाँच, ऑक्सीजन सहायता और नेबुलाइज़ेशन उपलब्ध हैं, और लाइफ़ सपोर्ट के साथ आपातकालीन सेवा दिन के 24 घंटे खुली रहती है।',
    '## हम मरीज़ों की देखभाल कैसे करते हैं',
    'हमारे रोगी-केंद्रित दृष्टिकोण में प्रश्न पूछने, समझ में आने वाली जानकारी पाने और आपकी गोपनीयता को महत्व दिया जाता है। जब भी निर्देश या अगला कदम स्पष्ट न हो, कृपया अपनी देखभाल टीम से पूछें।',
    '## समुदाय में',
    'डॉ. अंबेडकर रंजन के कार्य की चर्चा स्थानीय समाचार और रेडियो में हुई है। इनमें दिसंबर 2022 की समाचार कवरेज, 26 मार्च 2023 को मध्य विद्यालय, अमरी, अगरेर में स्मृति स्वास्थ्य शिविर की घोषणा, जुलाई 2023 की वह रिपोर्ट जिसमें सासाराम मंडल कारा में आईएमए रोहतास के स्वास्थ्य शिविर के चिकित्सकों में उनका नाम है, और माइग्रेन जागरूकता पर बातचीत की आकाशवाणी सासाराम की घोषणा शामिल हैं। इन्हें आप हमारे मीडिया और समुदाय पृष्ठ पर पढ़ सकते हैं।',
    '## मुलाकात के लिए',
    'अस्पताल सासाराम में रौज़ा रोड पर ईश्वर चंद्र विद्यासागर स्कूल के पास है। हमारे संपर्क पृष्ठ पर पता, फ़ोन नंबर, व्हाट्सऐप, समय और मानचित्र उपलब्ध हैं। ऑनलाइन बुकिंग नियोजित मुलाकात के लिए है। आपात स्थिति में स्थानीय आपात सेवा से संपर्क करें या तुरंत अस्पताल आएँ।',
  ].join('\n\n'),
});

const principalPointer = (slug) =>
  doc(
    'page',
    'principal-doctor',
    'Principal doctor',
    'प्रमुख चिकित्सक',
    'The hospital’s principal doctor.',
    'अस्पताल के प्रमुख चिकित्सक।',
    `/doctors/${slug}`,
    `/doctors/${slug}`,
  );

function loadTs(file, requires = {}) {
  const exports_ = {};
  const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  new Function('exports', 'require', js)(exports_, (name) => requires[name]);
  return exports_;
}
const cut = (text, max) => (text.length <= max ? text : text.slice(0, max - 1).replace(/\s+\S*$/, '') + '…');

/** The 25 reviewed-by-owner health guides, with Hindi title/summary/alt from scripts/data/health-hi.json. */
function healthArticles() {
  const lib = path.join(ROOT, 'apps/website/lib');
  const india = loadTs(path.join(lib, 'health-india.ts'));
  const articles = loadTs(path.join(lib, 'health-articles.ts'), { './health-india': india });
  const hi = JSON.parse(fs.readFileSync(path.join(__dirname, 'health-hi.json'), 'utf8'));
  return articles.healthDrafts.map((draft, index) => {
    const h = hi[draft.slug];
    if (!h) throw new Error('Missing Hindi text for ' + draft.slug);
    const e = draft.editorial;
    const document = doc(
      'article',
      draft.slug,
      draft.title,
      h.title,
      draft.summary,
      h.summary,
      articles.editorialBody(e),
      '',
      {
        category: draft.category,
        author: 'RM Hospital editorial team',
        seoTitle: cut(draft.seoTitle || articles.healthSeoTitles[draft.slug] || draft.title, 100),
        seoDescription: cut(draft.summary, 200),
        mediaSlot: `article-${draft.slug}`,
        displayOrder: index,
      },
    );
    const image = {
      slug: draft.slug,
      file: path.join(ROOT, 'apps/website/public', e.image),
      name: `Health guide illustration: ${draft.slug}`.slice(0, 160),
      alt: e.imageAlt,
      altHi: h.alt,
      source:
        'AI-generated original illustration made for the RM Hospital health library; not a photograph of real people or places.',
    };
    return { document, image };
  });
}

module.exports = { facilityDocuments, serviceDocuments, principalPointer, healthArticles, aboutBody, pair };
