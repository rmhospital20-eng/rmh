/** Original RM Hospital policy drafts. Publication requires hospital and legal approval. */
export type PolicyKind = 'privacy' | 'terms' | 'refund';
export type PolicySection = { id: string; title: string; text: string; titleHi: string; textHi: string };
export type PolicyDocument = {
  id?: string;
  kind: PolicyKind;
  version: string;
  title: string;
  titleHi: string;
  status: string;
  effectiveFrom: string | null;
  updatedAt: string | null;
  sections: PolicySection[];
};
const section = (
  id: string,
  title: string,
  text: string,
  titleHi: string,
  textHi: string,
): PolicySection => ({ id, title, text, titleHi, textHi });
export const policyDrafts: Record<PolicyKind, PolicyDocument> = {
  privacy: {
    kind: 'privacy',
    version: '3B-1',
    title: 'Privacy policy',
    titleHi: 'गोपनीयता नीति',
    status: 'draft',
    effectiveFrom: null,
    updatedAt: null,
    sections: [
      section(
        'identity',
        'Hospital identity and scope',
        'Rajneesh Memorial Hospital (RM Hospital) uses this policy to explain the handling of personal information through its website, appointment service and hospital portal. It covers visitors, patients, authorised representatives and account holders. The approved legal operator, hospital address and privacy contact must appear in the contact section before this policy takes effect. This policy does not replace the information and consent required for a clinical procedure.',
        'अस्पताल की पहचान और दायरा',
        'राजनीश मेमोरियल हॉस्पिटल (आरएम हॉस्पिटल) की यह नीति वेबसाइट, अपॉइंटमेंट सेवा और अस्पताल पोर्टल पर व्यक्तिगत जानकारी के उपयोग को समझाती है। यह आगंतुकों, रोगियों, अधिकृत प्रतिनिधियों और खाताधारकों पर लागू है। नीति प्रभावी होने से पहले स्वीकृत कानूनी संचालक, अस्पताल का पता और गोपनीयता संपर्क दर्ज होना आवश्यक है। यह किसी चिकित्सा प्रक्रिया की जानकारी और सहमति का स्थान नहीं लेती।',
      ),
      section(
        'information',
        'Information we collect',
        'Depending on the service, records may include your name, date of birth or estimated age, sex, contact number, optional email, patient number, guardian or emergency contact, appointments and identity-verification results. Clinical records may include history, observations, diagnoses, prescriptions, referrals and documents supplied for care. Billing records include charges, invoices, payment methods, transaction references, refunds and receipts. Account and technical records include authentication events, session information, access logs, language preferences and security audit events. Do not submit medical information in a public callback form.',
        'एकत्र की जाने वाली जानकारी',
        'सेवा के अनुसार नाम, जन्मतिथि या अनुमानित आयु, लिंग, मोबाइल, वैकल्पिक ईमेल, रोगी संख्या, अभिभावक या आपात संपर्क, अपॉइंटमेंट और पहचान सत्यापन के परिणाम दर्ज हो सकते हैं। चिकित्सा रिकॉर्ड में इतिहास, परीक्षण के अवलोकन, निदान, पर्चे, रेफरल और देखभाल के लिए दिए दस्तावेज़ हो सकते हैं। बिलिंग रिकॉर्ड में शुल्क, चालान, भुगतान के तरीके, लेनदेन संदर्भ, धनवापसी और रसीद शामिल हैं। खाते और तकनीकी रिकॉर्ड में लॉगिन, सत्र, पहुँच लॉग, भाषा और सुरक्षा गतिविधियाँ शामिल हैं। सार्वजनिक कॉलबैक फ़ॉर्म में चिकित्सा जानकारी न दें।',
      ),
      section(
        'sources',
        'Sources and methods of collection',
        'We receive information directly from you, from a verified representative acting within their authority, and from authorised hospital personnel recording care and administration. Enabled payment and communication providers may return transaction or delivery status. The website and portal generate limited technical and audit records as you use them. Information from another provider is used for care only through the applicable document verification and release workflow.',
        'जानकारी के स्रोत और तरीके',
        'जानकारी आपसे, अपने अधिकार की सीमा में कार्य करने वाले सत्यापित प्रतिनिधि से और उपचार या प्रशासन दर्ज करने वाले अधिकृत कर्मचारियों से मिलती है। चालू भुगतान या संचार प्रदाता लेनदेन और संदेश की स्थिति भेज सकते हैं। वेबसाइट और पोर्टल के उपयोग पर सीमित तकनीकी और ऑडिट रिकॉर्ड बनते हैं। अन्य प्रदाता के दस्तावेज़ लागू सत्यापन और जारी करने की प्रक्रिया के अनुसार उपयोग किए जाते हैं।',
      ),
      section(
        'purposes',
        'Purposes and applicable processing grounds',
        'We use necessary information to identify patients, arrange visits, provide and document healthcare, issue prescriptions and authorised documents, collect fees, resolve payments, answer requests and protect the service. Processing must have the consent or other ground applicable under the law in force, including lawful healthcare, emergency, statutory and record-keeping requirements where relevant. An acknowledgement of this policy is not blanket permission for unrelated uses. We do not sell patient information.',
        'उपयोग के उद्देश्य और लागू आधार',
        'आवश्यक जानकारी का उपयोग रोगी की पहचान, मुलाकात की व्यवस्था, उपचार और उसका रिकॉर्ड, पर्चे और अधिकृत दस्तावेज़ जारी करने, शुल्क लेने, भुगतान सुलझाने, अनुरोधों का उत्तर देने और सेवा की सुरक्षा के लिए होता है। उपयोग के लिए लागू कानून के अनुसार सहमति या अन्य वैध आधार होना चाहिए, जिसमें उचित होने पर उपचार, आपात स्थिति, वैधानिक और रिकॉर्ड रखने की आवश्यकताएँ शामिल हैं। इस नीति की स्वीकृति असंबंधित उपयोग की खुली अनुमति नहीं है। रोगियों की जानकारी बेची नहीं जाती।',
      ),
      section(
        'communications',
        'Operational and optional communications',
        'Appointment updates, payment status, document availability and account-security messages support your requested service. Delivery depends on the channels actually enabled by the hospital; a queued message is not proof of delivery. Optional marketing and feedback choices are recorded separately and can be changed in privacy settings without cancelling care. No external marketing or notification provider is activated in this local development environment.',
        'सेवा संबंधी और वैकल्पिक संदेश',
        'अपॉइंटमेंट, भुगतान की स्थिति, दस्तावेज़ की उपलब्धता और खाते की सुरक्षा संबंधी संदेश आपकी माँगी गई सेवा का हिस्सा हैं। संदेश मिलना अस्पताल द्वारा चालू माध्यमों पर निर्भर है; कतार में होना पहुँचने का प्रमाण नहीं है। प्रचार और प्रतिक्रिया के वैकल्पिक विकल्प अलग दर्ज होते हैं और उपचार रद्द किए बिना गोपनीयता सेटिंग में बदले जा सकते हैं। स्थानीय विकास वातावरण में बाहरी प्रचार या संदेश सेवा सक्रिय नहीं है।',
      ),
      section(
        'consent',
        'Consent and withdrawal',
        'Where consent is required, we explain the purpose and seek an appropriate choice. You may withdraw optional consent through the portal or the approved privacy contact. Withdrawal affects future consent-based processing and does not invalidate earlier lawful processing. It may limit a service that needs that information. It does not automatically erase signed clinical records, financial records or information retained under a legal obligation or hold. Clinical consent is managed separately.',
        'सहमति और उसकी वापसी',
        'जहाँ सहमति आवश्यक है, उद्देश्य समझाकर उचित विकल्प माँगा जाता है। वैकल्पिक सहमति पोर्टल या स्वीकृत गोपनीयता संपर्क से वापस ली जा सकती है। वापसी भविष्य के सहमति-आधारित उपयोग पर लागू होती है और पहले के वैध उपयोग को अमान्य नहीं करती। आवश्यक जानकारी न मिलने पर संबंधित सेवा सीमित हो सकती है। हस्ताक्षरित चिकित्सा रिकॉर्ड, वित्तीय रिकॉर्ड या कानूनी आवश्यकता से रखी जानकारी अपने-आप मिटती नहीं है। चिकित्सा सहमति अलग संभाली जाती है।',
      ),
      section(
        'access',
        'Authorised personnel and care access',
        'Access depends on the assigned role, branch and care relationship. Reception and billing workspaces do not automatically disclose confidential clinical notes. Treating clinicians use applicable care assignments; records-custodian approvals are restricted and audited. A shared telephone number, name or booking reference alone does not authorise access to another patient’s records. Released patient information is available only through the applicable ownership and release checks.',
        'अधिकृत कर्मचारी और रिकॉर्ड तक पहुँच',
        'पहुँच भूमिका, शाखा और देखभाल संबंध पर निर्भर है। रिसेप्शन और बिलिंग को गोपनीय चिकित्सा टिप्पणियाँ अपने-आप नहीं मिलतीं। उपचार करने वाले चिकित्सक लागू देखभाल अनुमति का उपयोग करते हैं; रिकॉर्ड संरक्षक की मंज़ूरी सीमित और ऑडिट में दर्ज होती है। साझा मोबाइल, नाम या बुकिंग संदर्भ से दूसरे रोगी के रिकॉर्ड का अधिकार नहीं मिलता। जारी जानकारी स्वामित्व और जारी करने की जाँच के बाद ही उपलब्ध होती है।',
      ),
      section(
        'sharing',
        'Sharing and service providers',
        'Information may be shared with authorised care participants and processors only for a necessary, approved purpose, or with authorities when lawfully required. External hosting, messaging, payment and private scanning services require approved configuration and agreements before activation. The hospital must identify its actual processors and storage arrangements before launch. No public malware-scanning service is used for medical documents; uploads remain unavailable without an approved private scanner.',
        'जानकारी साझा करना और सेवा प्रदाता',
        'जानकारी आवश्यक और स्वीकृत उद्देश्य के लिए अधिकृत देखभाल कर्मियों और सेवा प्रदाताओं से, या कानूनी आवश्यकता पर संबंधित प्राधिकरण से साझा हो सकती है। बाहरी होस्टिंग, संदेश, भुगतान और निजी स्कैनिंग सेवा चालू करने से पहले स्वीकृत सेटिंग और समझौते आवश्यक हैं। लॉन्च से पहले वास्तविक सेवा प्रदाताओं और भंडारण की व्यवस्था बतानी होगी। चिकित्सा दस्तावेज़ सार्वजनिक मालवेयर स्कैनर को नहीं भेजे जाते; स्वीकृत निजी स्कैनर के बिना अपलोड बंद रहता है।',
      ),
      section(
        'payments',
        'Payment-provider processing',
        'When online payments are enabled, Razorpay handles checkout information under its own applicable terms and privacy notice. The hospital records the amount, payment status and references needed for accounting, reconciliation and refunds. Do not send card numbers, PINs or payment passwords to reception or through a contact form. Local development does not collect real payments. Payment confirmation is based on backend verification, not the checkout screen alone.',
        'भुगतान प्रदाता द्वारा उपयोग',
        'ऑनलाइन भुगतान चालू होने पर रेज़रपे अपने लागू नियमों और गोपनीयता सूचना के अनुसार चेकआउट जानकारी संभालता है। अस्पताल लेखांकन, मिलान और धनवापसी के लिए आवश्यक राशि, स्थिति और संदर्भ रखता है। कार्ड नंबर, पिन या भुगतान पासवर्ड रिसेप्शन या संपर्क फ़ॉर्म में न भेजें। स्थानीय विकास में वास्तविक भुगतान नहीं लिया जाता। भुगतान की पुष्टि सर्वर के सत्यापन से होती है, केवल चेकआउट स्क्रीन से नहीं।',
      ),
      section(
        'children',
        'Children and authorised representatives',
        'A parent or lawful guardian must provide the authority and consent required for a child’s information. Representatives must be verified and their access limited to its approved purpose and duration, with revocation available. Disability alone does not establish a lack of capacity or authorise a representative; any lawful guardianship requirement must be assessed individually. The hospital may request appropriate evidence without publishing it. Self-service adult booking does not grant family-record access. Where verified dependant access is unavailable, reception must arrange the visit through the authorised registration process.',
        'बच्चे और अधिकृत प्रतिनिधि',
        'बच्चे की जानकारी के लिए माता-पिता या वैध अभिभावक को आवश्यक अधिकार और सहमति देनी होगी। प्रतिनिधि का सत्यापन और पहुँच का उद्देश्य व अवधि सीमित होना आवश्यक है तथा अनुमति वापस ली जा सकती है। केवल दिव्यांगता से सहमति देने की क्षमता का अभाव या प्रतिनिधि का अधिकार नहीं माना जाता; वैध अभिभावक की आवश्यकता का व्यक्तिगत आकलन होना चाहिए। अस्पताल उचित प्रमाण माँग सकता है; उसे सार्वजनिक नहीं किया जाता। वयस्क की स्वयं बुकिंग से परिवार के रिकॉर्ड की पहुँच नहीं मिलती। सत्यापित आश्रित सुविधा उपलब्ध न हो तो रिसेप्शन अधिकृत पंजीकरण प्रक्रिया से मुलाकात तय करेगा।',
      ),
      section(
        'cookies',
        'Cookies, preferences and analytics',
        'Essential authentication cookies support sign-in and secure sessions. The browser may remember a language preference. Sensitive patient or medical information must not be saved in browser local storage or offline service-worker caches. Advertising pixels and third-party analytics are disabled by default. Any later optional analytics must be disclosed, enabled only with the applicable consent and limited to events without identifiers, booking references, medical or payment details. An embedded Google map may connect to Google when it loads, sharing normal connection information such as your IP address and browser details under Google’s privacy terms. Opening directions or WhatsApp follows an external link only when you choose it. Do not include medical information in map queries or prefilled messages.',
        'कुकी, भाषा और विश्लेषण',
        'आवश्यक प्रमाणीकरण कुकी लॉगिन और सुरक्षित सत्र में मदद करती हैं। ब्राउज़र भाषा की पसंद याद रख सकता है। संवेदनशील रोगी या चिकित्सा जानकारी लोकल स्टोरेज या ऑफलाइन कैश में नहीं रखी जानी चाहिए। विज्ञापन पिक्सेल और बाहरी विश्लेषण डिफ़ॉल्ट रूप से बंद हैं। आगे विश्लेषण चालू हो तो उसकी जानकारी, लागू सहमति और पहचान, बुकिंग संदर्भ, चिकित्सा या भुगतान विवरण रहित सीमित घटनाएँ आवश्यक होंगी। एम्बेड किया गया Google नक्शा लोड होने पर Google से जुड़ सकता है। इस दौरान IP पता और ब्राउज़र विवरण जैसी सामान्य कनेक्शन जानकारी Google की गोपनीयता शर्तों के अधीन साझा हो सकती है। दिशा-निर्देश या व्हाट्सऐप का बाहरी लिंक आपके चुनने पर खुलता है। नक्शे की खोज या पहले से भरे संदेश में चिकित्सा जानकारी शामिल न करें।',
      ),
      section(
        'security',
        'Storage and reasonable safeguards',
        'The application uses permission checks, authenticated sessions, restricted document access and audit records. These controls reduce risk but do not guarantee absolute security. Deployment location, hosting, backup, access administration and processor arrangements must be approved and disclosed before operational launch. This document makes no claim of certification or of an encryption or residency arrangement that has not been verified. Keep credentials private and sign out on shared devices.',
        'भंडारण और उचित सुरक्षा उपाय',
        'एप्लिकेशन में अनुमति जाँच, प्रमाणित सत्र, सीमित दस्तावेज़ पहुँच और ऑडिट रिकॉर्ड हैं। ये जोखिम घटाते हैं, पूर्ण सुरक्षा की गारंटी नहीं देते। परिचालन लॉन्च से पहले स्थान, होस्टिंग, बैकअप, पहुँच प्रशासन और सेवा प्रदाता की व्यवस्था स्वीकृत और घोषित होनी चाहिए। यह दस्तावेज़ किसी अप्रमाणित प्रमाणन, एन्क्रिप्शन या डेटा-स्थान व्यवस्था का दावा नहीं करता। पासवर्ड निजी रखें और साझा उपकरण पर साइन आउट करें।',
      ),
      section(
        'retention',
        'Medical, financial and other record retention',
        'Retention depends on the record class, applicable healthcare, accounting and other law, the purpose of care and approved hospital schedules. No single retention period is asserted for all records. Signed clinical and issued financial records are preserved with corrections or reversals rather than silently overwritten. Retention settings do not themselves delete records. A legal hold, dispute or statutory obligation may require longer preservation. Erasure requests receive a reasoned review and do not automatically remove the clinical history.',
        'चिकित्सा, वित्तीय और अन्य रिकॉर्ड का रखरखाव',
        'रिकॉर्ड रखने की अवधि उसके प्रकार, लागू चिकित्सा व लेखांकन कानून, देखभाल के उद्देश्य और स्वीकृत अस्पताल समय-सारणी पर निर्भर है। सभी रिकॉर्ड के लिए एक अवधि का दावा नहीं किया जाता। हस्ताक्षरित चिकित्सा और जारी वित्तीय रिकॉर्ड चुपचाप बदलने के बजाय संशोधन या रिवर्सल सहित सुरक्षित रहते हैं। अवधि की सेटिंग अपने-आप रिकॉर्ड नहीं मिटाती। कानूनी रोक, विवाद या वैधानिक दायित्व के कारण अधिक समय तक रखना पड़ सकता है। मिटाने का अनुरोध कारण सहित जाँचा जाता है; इतिहास स्वतः नहीं हटता।',
      ),
      section(
        'rights',
        'Requests, corrections and copies',
        'You may ask to access or obtain copies of your information, correct inaccurate demographic details, review consent, raise a grievance or request restriction or erasure review, as applicable. Use the signed-in privacy workspace or the approved contact. We verify identity and representative authority before disclosure. Corrections to signed records use a traceable addendum. Some internal notes and third-party information may be restricted; the hospital will explain an applicable refusal. A portal target date is an operational target and does not replace a shorter legal deadline where one applies.',
        'अनुरोध, सुधार और प्रतियाँ',
        'आप लागू नियमों के अनुसार जानकारी देखने या उसकी प्रति, जनसांख्यिकीय सुधार, सहमति की समीक्षा, शिकायत, उपयोग सीमित करने या मिटाने की समीक्षा माँग सकते हैं। लॉगिन के बाद गोपनीयता कार्यक्षेत्र या स्वीकृत संपर्क का उपयोग करें। जानकारी देने से पहले पहचान और प्रतिनिधि का अधिकार जाँचा जाता है। हस्ताक्षरित रिकॉर्ड का सुधार स्पष्ट परिशिष्ट से होता है। कुछ आंतरिक टिप्पणियाँ और तृतीय पक्ष की जानकारी सीमित हो सकती हैं; लागू अस्वीकृति का कारण बताया जाएगा। पोर्टल की लक्ष्य तारीख किसी छोटी कानूनी समय-सीमा का स्थान नहीं लेती।',
      ),
      section(
        'law',
        'Applicable law and phased commencement',
        'The hospital must assess the Digital Personal Data Protection Act, 2023 and the Digital Personal Data Protection Rules, 2025, including their commencement notifications and corrigenda, against the processing actually undertaken. Commencement is phased; enactment does not mean every duty is already in force. As at 29 November 2026, the Consent Manager registration phase has commenced; key patient-data duties and rights are scheduled for 13 May 2027 under the notified timetable. The hospital portal is not represented as a registered Consent Manager. Transitional obligations under the Information Technology Act and the 2011 sensitive-personal-data rules may remain relevant until displaced, alongside professional confidentiality and applicable medical-record duties. The legal reviewer must confirm the provisions in force on the approved effective date. This policy does not certify legal compliance.',
        'लागू कानून और चरणबद्ध प्रभाव',
        'अस्पताल को वास्तविक डेटा उपयोग के अनुसार डिजिटल व्यक्तिगत डेटा संरक्षण अधिनियम, 2023 और नियम, 2025, उनकी प्रारंभ अधिसूचनाओं और शुद्धिपत्रों का आकलन करना होगा। प्रावधान चरणों में प्रभावी होते हैं; कानून बनने से सभी दायित्व तत्काल लागू नहीं हो जाते। 29 नवंबर 2026 तक सहमति प्रबंधक पंजीकरण का चरण शुरू हो चुका है; अधिसूचित समय-सारणी के अनुसार मुख्य डेटा दायित्व और अधिकार 13 मई 2027 से प्रभावी होने निर्धारित हैं। अस्पताल पोर्टल को पंजीकृत सहमति प्रबंधक नहीं बताया जाता। सूचना प्रौद्योगिकी अधिनियम और 2011 के संवेदनशील डेटा नियमों के संक्रमणकालीन दायित्व, पेशेवर गोपनीयता और चिकित्सा रिकॉर्ड संबंधी नियम लागू हो सकते हैं। कानूनी समीक्षक स्वीकृत प्रभावी तारीख पर लागू प्रावधानों की पुष्टि करेगा। यह नीति कानूनी अनुपालन का प्रमाणपत्र नहीं है।',
      ),
      section(
        'incidents',
        'Incidents, third-party links and changes',
        'Suspected unauthorised access should be reported promptly to the approved privacy contact without sending passwords or unnecessary clinical details. The hospital will assess, contain and document incidents and make notifications where the law in force requires them. Linked third-party services have their own policies. Material policy changes are issued as a new version with an effective date; previous published versions remain available. A new acknowledgement may be requested when appropriate.',
        'घटनाएँ, बाहरी लिंक और बदलाव',
        'अनधिकृत पहुँच की आशंका हो तो पासवर्ड या अनावश्यक चिकित्सा विवरण भेजे बिना स्वीकृत संपर्क को जल्द बताएँ। अस्पताल घटना की जाँच, नियंत्रण और रिकॉर्ड करेगा तथा लागू कानून के अनुसार सूचनाएँ देगा। बाहरी सेवाओं की अपनी नीतियाँ हैं। महत्वपूर्ण बदलाव नई आवृत्ति और प्रभावी तारीख के साथ जारी होते हैं; प्रकाशित पुरानी आवृत्तियाँ उपलब्ध रहती हैं। उचित होने पर नई स्वीकृति माँगी जा सकती है।',
      ),
      section(
        'contact',
        'Privacy questions and grievances',
        'Use the approved privacy contact shown below, or the patient portal’s Privacy and requests service, to ask a question or raise a concern. Provide only the information needed to locate your request through a secure channel. If unresolved, you retain the complaint and remedy rights available under applicable law, including the competent statutory authority when that route is in force. The hospital must configure its legal operator, postal address, privacy contact and grievance process before publication.',
        'गोपनीयता संबंधी प्रश्न और शिकायत',
        'प्रश्न या शिकायत के लिए नीचे दिया स्वीकृत गोपनीयता संपर्क या रोगी पोर्टल की गोपनीयता और अनुरोध सेवा चुनें। सुरक्षित माध्यम में अनुरोध खोजने भर की आवश्यक जानकारी दें। समाधान न मिलने पर लागू कानून के शिकायत और उपचार अधिकार बने रहते हैं, जिनमें प्रभावी होने पर सक्षम वैधानिक प्राधिकरण का मार्ग शामिल है। प्रकाशन से पहले कानूनी संचालक, डाक पता, गोपनीयता संपर्क और शिकायत प्रक्रिया दर्ज करना आवश्यक है।',
      ),
    ],
  },
  terms: {
    kind: 'terms',
    version: '3B-1',
    title: 'Terms and conditions',
    titleHi: 'नियम और शर्तें',
    status: 'draft',
    effectiveFrom: null,
    updatedAt: null,
    sections: [
      section(
        'acceptance',
        'Introduction and acceptance',
        'These terms govern use of RM Hospital’s website, appointment service and portal. Read them with the privacy and cancellation policies before booking. The hospital’s approved legal operator and contact details identify the service provider. Acceptance applies to these service terms and does not replace informed clinical consent or reduce statutory patient rights.',
        'परिचय और स्वीकृति',
        'ये शर्तें आरएम हॉस्पिटल की वेबसाइट, अपॉइंटमेंट और पोर्टल पर लागू हैं। बुकिंग से पहले गोपनीयता और रद्दीकरण नीति भी पढ़ें। स्वीकृत कानूनी संचालक और संपर्क सेवा प्रदाता की पहचान बताते हैं। स्वीकृति केवल सेवा की शर्तों की है; यह सूचित चिकित्सा सहमति का स्थान नहीं लेती और रोगी के वैधानिक अधिकार कम नहीं करती।',
      ),
      section(
        'eligibility',
        'Eligibility, identity and guardians',
        'Use accurate information and an account you are authorised to use. Adult self-booking requires the applicable verified identity. A parent, guardian or representative is responsible for establishing lawful authority when acting for another person. A shared phone, name or booking reference is not authority to access records. If the required verification is unavailable online, contact reception for an authorised assisted booking.',
        'पात्रता, पहचान और अभिभावक',
        'सही जानकारी और अधिकृत खाते का उपयोग करें। वयस्क की स्वयं बुकिंग के लिए लागू पहचान सत्यापन आवश्यक है। अन्य व्यक्ति के लिए कार्य करने वाले माता-पिता, अभिभावक या प्रतिनिधि को वैध अधिकार स्थापित करना होगा। साझा फ़ोन, नाम या बुकिंग संदर्भ रिकॉर्ड की अनुमति नहीं है। ऑनलाइन सत्यापन उपलब्ध न हो तो रिसेप्शन से अधिकृत सहायता लें।',
      ),
      section(
        'use',
        'Website, portal and account security',
        'Keep login credentials and verification codes private, check details before submission and sign out on shared devices. Tell the hospital promptly if an account may be compromised. Do not impersonate others, attempt unauthorised access, upload unlawful or malicious files, interfere with the service, scrape private records or submit misleading requests. The hospital may restrict access to protect patients and investigate misuse, with appropriate review and lawful access to care preserved.',
        'वेबसाइट, पोर्टल और खाते की सुरक्षा',
        'लॉगिन और सत्यापन कोड निजी रखें, भेजने से पहले विवरण जाँचें और साझा उपकरण से साइन आउट करें। खाते के दुरुपयोग की आशंका तुरंत बताएँ। किसी की नकल, अनधिकृत पहुँच, अवैध या हानिकारक फ़ाइल, सेवा में बाधा, निजी रिकॉर्ड निकालना या भ्रामक अनुरोध वर्जित हैं। अस्पताल रोगियों की सुरक्षा और जाँच के लिए पहुँच सीमित कर सकता है; उचित समीक्षा और वैध उपचार पहुँच बनी रहेगी।',
      ),
      section(
        'booking',
        'Booking, confirmation and availability',
        'Choose a doctor and a current available slot. Availability is checked again when the backend processes the request; another patient may take a slot before confirmation. A payment hold, checkout message or debit alone is not an appointment confirmation. Rely on the booking status and reference issued by the hospital system. Doctor availability can change because of clinical priorities, illness or other circumstances; reception will handle an affected confirmed visit through the applicable cancellation or rescheduling process.',
        'बुकिंग, पुष्टि और उपलब्धता',
        'चिकित्सक और उपलब्ध समय चुनें। सर्वर अनुरोध संभालते समय उपलब्धता दोबारा जाँचता है; पुष्टि से पहले समय कोई अन्य रोगी ले सकता है। भुगतान हेतु रोक, चेकआउट संदेश या खाते से राशि कटना अकेले अपॉइंटमेंट की पुष्टि नहीं है। अस्पताल प्रणाली की स्थिति और संदर्भ पर भरोसा करें। उपचार की प्राथमिकता, बीमारी या अन्य कारण से उपलब्धता बदल सकती है; रिसेप्शन प्रभावित पुष्टि की गई मुलाकात पर लागू प्रक्रिया अपनाएगा।',
      ),
      section(
        'fees',
        'Consultation fees and payments',
        'The review screen shows the consultation fee and the backend validates it before creating the booking. Any additional service, charge or discount requires a lawful, explained basis and the relevant billing approval. Use only payment methods offered by the hospital. Online payment is confirmed only after verified capture. A failed, pending, duplicate or late payment is reconciled against the hospital ledger; do not pay repeatedly while a debit remains unresolved. Local development does not accept real payments.',
        'परामर्श शुल्क और भुगतान',
        'समीक्षा स्क्रीन शुल्क दिखाती है और बुकिंग से पहले सर्वर उसकी जाँच करता है। अतिरिक्त सेवा, शुल्क या छूट का वैध व स्पष्ट आधार और संबंधित बिलिंग मंज़ूरी आवश्यक है। अस्पताल द्वारा दिए तरीके से ही भुगतान करें। ऑनलाइन भुगतान सत्यापित कैप्चर के बाद पुष्ट होता है। विफल, लंबित, दोहरे या देर से हुए भुगतान का लेजर से मिलान होता है; अनसुलझी कटौती पर बार-बार भुगतान न करें। स्थानीय विकास में वास्तविक भुगतान स्वीकार नहीं होता।',
      ),
      section(
        'arrival',
        'Arrival, delays and patient responsibilities',
        'Follow the arrival instructions on your confirmed booking and bring relevant records, medicines information and an authorised identity reference when requested. Provide accurate history, allergies and current treatment information to your clinician. Appointment times help manage the queue and may change with clinical needs. If you expect to be late, contact reception. Late arrival and no-show handling follow the policy attached to the visit; no undisclosed charge is created by these terms.',
        'आगमन, देरी और रोगी की ज़िम्मेदारी',
        'पुष्टि पर दिए आगमन निर्देश मानें और माँगे जाने पर संबंधित रिकॉर्ड, दवाओं की जानकारी और अधिकृत पहचान लाएँ। चिकित्सक को सही इतिहास, एलर्जी और चल रहे उपचार की जानकारी दें। समय कतार की व्यवस्था में मदद करता है और चिकित्सा आवश्यकता से बदल सकता है। देर होने की संभावना पर रिसेप्शन को बताएँ। देरी या अनुपस्थिति पर मुलाकात से जुड़ी नीति लागू है; इन शर्तों से कोई छिपा शुल्क नहीं बनता।',
      ),
      section(
        'changes',
        'Rescheduling, cancellations and refunds',
        'Review the current quote before changing or cancelling a visit. The booking’s recorded cancellation-policy version determines the applicable cut-off and deduction; changes do not retrospectively alter earlier bookings. Paid transfers may require reception and independent billing approval, with any fee difference shown. Hospital-initiated cancellations, exceptional circumstances and unresolved payments need the relevant staff review. The cancellation and refund policy explains full and partial refunds, approval, provider processing and tracking.',
        'समय परिवर्तन, रद्दीकरण और धनवापसी',
        'मुलाकात बदलने या रद्द करने से पहले वर्तमान अनुमान देखें। बुकिंग में दर्ज नीति की आवृत्ति से समय-सीमा और कटौती तय होती है; नई नीति पुरानी बुकिंग पर पीछे से लागू नहीं होती। भुगतान वाली मुलाकात बदलने में रिसेप्शन और स्वतंत्र बिलिंग मंज़ूरी तथा शुल्क का अंतर लागू हो सकता है। अस्पताल द्वारा रद्दीकरण, असाधारण स्थिति और अनसुलझे भुगतान की कर्मचारी समीक्षा होती है। धनवापसी नीति में पूर्ण व आंशिक वापसी, मंज़ूरी, प्रदाता प्रक्रिया और ट्रैकिंग दी गई है।',
      ),
      section(
        'medical',
        'Medical information and emergencies',
        'Website and library content provides general information and does not diagnose, prescribe or replace an individual consultation. Only confirmed services and reviewed articles are published as hospital information. Online booking and contact forms are not monitored emergency-care channels and do not promise emergency availability. For an emergency, contact local emergency services or seek appropriate urgent care; do not wait for a callback or online confirmation.',
        'चिकित्सा जानकारी और आपात स्थिति',
        'वेबसाइट और पुस्तकालय की जानकारी सामान्य है; यह निदान, दवा या व्यक्तिगत परामर्श का स्थान नहीं लेती। अस्पताल की केवल पुष्टि की सेवाएँ और समीक्षित लेख प्रकाशित होते हैं। ऑनलाइन बुकिंग और संपर्क फ़ॉर्म आपात देखभाल के लिए निगरानी वाले माध्यम नहीं हैं और आपात उपलब्धता का वादा नहीं करते। आपात स्थिति में स्थानीय आपात सेवा या उचित तत्काल उपचार लें; कॉलबैक या ऑनलाइन पुष्टि की प्रतीक्षा न करें।',
      ),
      section(
        'documents',
        'Prescriptions and medical documents',
        'Portal access is limited to records released under the hospital’s authorisation rules. Confidential internal notes are not automatically disclosed. A withdrawn or superseded prescription must not be used as a current prescription; check its status and any correction notice. Printed copies preserve the original record reference and status. Ask the treating clinician about clinical changes and use the records process to request authorised copies or corrections.',
        'पर्चे और चिकित्सा दस्तावेज़',
        'पोर्टल पर अस्पताल की अनुमति के अनुसार जारी रिकॉर्ड ही मिलते हैं। गोपनीय आंतरिक टिप्पणियाँ अपने-आप नहीं दिखाई जातीं। वापस लिया या बदला गया पर्चा वर्तमान पर्चे की तरह उपयोग न करें; स्थिति और सुधार सूचना देखें। प्रिंट में मूल संदर्भ और स्थिति रहती है। उपचार में बदलाव चिकित्सक से पूछें और अधिकृत प्रति या सुधार रिकॉर्ड प्रक्रिया से माँगें।',
      ),
      section(
        'intellectual',
        'Intellectual property and third-party services',
        'RM Hospital branding and original website material belong to their respective rights holders. Personal use and printing of your authorised appointment and care documents is permitted; commercial reuse of branding or content requires permission. Third-party payment, map or messaging services have separate terms. Following an external link is your choice; the hospital does not control every third-party service or guarantee its availability.',
        'बौद्धिक संपदा और बाहरी सेवाएँ',
        'आरएम हॉस्पिटल का ब्रांड और मूल सामग्री संबंधित अधिकारधारकों की है। अपने अधिकृत मुलाकात और देखभाल दस्तावेज़ का निजी उपयोग और प्रिंट किया जा सकता है; व्यावसायिक उपयोग के लिए अनुमति चाहिए। बाहरी भुगतान, नक्शा और संदेश सेवा की अलग शर्तें हैं। बाहरी लिंक खोलना आपका विकल्प है; हर बाहरी सेवा पर अस्पताल का नियंत्रण या उपलब्धता की गारंटी नहीं है।',
      ),
      section(
        'availability',
        'Temporary unavailability and fair liability',
        'Maintenance, network problems or provider disruption may interrupt online services. Contact reception for available alternatives and use approved downtime arrangements for care. The hospital will address errors and disputes fairly, considering the facts and applicable law. These terms do not exclude liability that cannot lawfully be excluded, excuse negligence where the law provides a remedy, or waive consumer, patient or data-protection rights.',
        'अस्थायी अनुपलब्धता और उचित दायित्व',
        'रखरखाव, नेटवर्क या प्रदाता की समस्या से ऑनलाइन सेवा रुक सकती है। उपलब्ध विकल्पों के लिए रिसेप्शन और उपचार के लिए स्वीकृत वैकल्पिक व्यवस्था अपनाएँ। अस्पताल तथ्यों और लागू कानून के अनुसार त्रुटि और विवाद निष्पक्ष रूप से देखेगा। ये शर्तें कानून से हटाए न जा सकने वाले दायित्व, लापरवाही के वैध उपचार या उपभोक्ता, रोगी व डेटा-सुरक्षा अधिकार समाप्त नहीं करतीं।',
      ),
      section(
        'law',
        'Applicable law, grievances and changes',
        'Applicable Indian law governs the service, subject to mandatory rights and the competent forum provided by law. No exclusive court location is asserted without verified hospital information and legal review. Raise concerns through the approved support or grievance contact, quoting only necessary references through a secure channel. Published terms show their version and effective date; changed terms apply prospectively as appropriate, and earlier accepted versions remain recorded. Legal approval and complete hospital contacts are required before publication.',
        'लागू कानून, शिकायत और बदलाव',
        'सेवा पर लागू भारतीय कानून तथा अनिवार्य अधिकार और कानून द्वारा निर्धारित सक्षम मंच लागू हैं। सत्यापित अस्पताल जानकारी और कानूनी समीक्षा के बिना विशेष न्यायालय का स्थान तय नहीं किया जाता। स्वीकृत सहायता या शिकायत संपर्क पर सुरक्षित माध्यम में आवश्यक संदर्भ दें। प्रकाशित शर्तों में आवृत्ति और प्रभावी तारीख रहती है; बदलाव उचित रूप से भविष्य के लिए लागू होते हैं और पहले स्वीकार की आवृत्तियाँ दर्ज रहती हैं। प्रकाशन से पहले कानूनी मंज़ूरी और अस्पताल के पूरे संपर्क आवश्यक हैं।',
      ),
    ],
  },
  refund: {
    kind: 'refund',
    version: '3B-1',
    title: 'Cancellation and refund policy',
    titleHi: 'रद्दीकरण और धनवापसी नीति',
    status: 'draft',
    effectiveFrom: null,
    updatedAt: null,
    sections: [
      section(
        'scope',
        'Scope and the policy attached to your booking',
        'This policy covers outpatient appointment cancellations, rescheduling and related payment refunds recorded in RM Hospital’s system. The numerical cut-off, permitted deduction and eligibility come from the cancellation-policy version stored with your booking. Review the backend-generated quote before confirming cancellation. This text does not create a separate fee or override the recorded policy, an approved exception or a statutory right.',
        'दायरा और बुकिंग से जुड़ी नीति',
        'यह नीति आरएम हॉस्पिटल की प्रणाली में दर्ज ओपीडी मुलाकात रद्द करने, समय बदलने और संबंधित भुगतान वापसी पर लागू है। समय-सीमा, अनुमत कटौती और पात्रता बुकिंग में दर्ज नीति से आती है। रद्द करने से पहले सर्वर से बना अनुमान देखें। यह पाठ अलग शुल्क नहीं बनाता और दर्ज नीति, स्वीकृत अपवाद या वैधानिक अधिकार को नहीं बदलता।',
      ),
      section(
        'patient',
        'Patient-requested cancellation',
        'Use Manage appointment after verifying the account that owns an eligible booking. The booking reference or patient name alone does not grant access. You will see the amount paid, applicable deduction and estimated refundable amount before confirmation. Cancellation is rechecked against the latest visit and payment state. If the system cannot safely resolve eligibility or ownership, contact reception. Do not assume a visit is cancelled until its recorded status changes.',
        'रोगी द्वारा रद्दीकरण',
        'पात्र बुकिंग के स्वामी खाते का सत्यापन करके अपॉइंटमेंट प्रबंधन खोलें। केवल संदर्भ या नाम से पहुँच नहीं मिलती। पुष्टि से पहले भुगतान, कटौती और अनुमानित वापसी दिखती है। पुष्टि पर मुलाकात और भुगतान की स्थिति फिर जाँची जाती है। पात्रता या स्वामित्व स्पष्ट न हो तो रिसेप्शन से संपर्क करें। दर्ज स्थिति बदले बिना मुलाकात रद्द न मानें।',
      ),
      section(
        'hospital',
        'Hospital or doctor cancellation',
        'When the hospital or doctor cannot provide a confirmed visit, reception will review an alternative appointment or cancellation with you. A patient late-cancellation deduction must not be applied automatically to a hospital-initiated cancellation. Billing must review the applicable full refund, transfer or other lawful remedy, preserving the original payment and cancellation record. Contact support if a notification and the portal status disagree.',
        'अस्पताल या चिकित्सक द्वारा रद्दीकरण',
        'पुष्टि की मुलाकात उपलब्ध न हो तो रिसेप्शन आपके साथ नया समय या रद्दीकरण देखेगा। अस्पताल द्वारा रद्द करने पर रोगी की देर से रद्दीकरण कटौती अपने-आप नहीं लगनी चाहिए। बिलिंग मूल भुगतान और रद्दीकरण रिकॉर्ड सुरक्षित रखते हुए पूर्ण वापसी, हस्तांतरण या अन्य वैध समाधान की समीक्षा करेगा। संदेश और पोर्टल की स्थिति अलग हो तो सहायता लें।',
      ),
      section(
        'reschedule',
        'Rescheduling and fee differences',
        'Available unpaid visits may be moved under the scheduling rules. A paid visit may require reception to request a transfer and a different billing user to approve it. Transfers keep the original visit and money trail and apply only to the same patient. Any extra amount to collect or refund to approve is shown first. A new slot is subject to availability; changing a visit does not guarantee a requested time or permit transfer to another person.',
        'समय बदलना और शुल्क का अंतर',
        'बिना भुगतान की उपलब्ध मुलाकात समय-सारणी के नियमों से बदली जा सकती है। भुगतान वाली मुलाकात में रिसेप्शन के अनुरोध और दूसरे बिलिंग उपयोगकर्ता की मंज़ूरी की आवश्यकता हो सकती है। मूल मुलाकात और धन का रिकॉर्ड बना रहता है तथा हस्तांतरण उसी रोगी के लिए होता है। अतिरिक्त देय या वापसी की राशि पहले दिखाई जाती है। नया समय उपलब्धता पर निर्भर है; इच्छित समय या दूसरे व्यक्ति को हस्तांतरण की गारंटी नहीं है।',
      ),
      section(
        'calculation',
        'Cut-offs, deductions, full and partial refunds',
        'The cancellation quote is the source of truth for the cut-off and deduction for your booking. The deduction is capped at the amount paid; an unpaid or free booking does not create a cancellation debt through this flow. The refundable amount is the eligible collected amount less the applicable deduction and any refund already recorded. Full or partial refunds require the applicable approval. Policy changes apply to future bookings and do not silently increase deductions on existing visits.',
        'समय-सीमा, कटौती और पूर्ण या आंशिक वापसी',
        'आपकी बुकिंग की समय-सीमा और कटौती के लिए रद्दीकरण अनुमान अधिकृत आधार है। कटौती भुगतान राशि से अधिक नहीं होती; बिना भुगतान या निःशुल्क बुकिंग पर इस प्रक्रिया से रद्दीकरण ऋण नहीं बनता। पात्र जमा राशि से लागू कटौती और पहले दर्ज वापसी घटाकर वापसी तय होती है। पूर्ण या आंशिक वापसी के लिए लागू मंज़ूरी चाहिए। नीति बदलने से मौजूदा मुलाकात की कटौती चुपचाप नहीं बढ़ती।',
      ),
      section(
        'no-show',
        'No-shows and services already received',
        'A no-show is recorded under the hospital’s attendance rules. There is no additional public no-show percentage in this document. Reception and billing review eligibility using the policy and facts of the visit. Payment for a consultation or service already provided is not automatically refundable by cancelling an appointment; concerns about quality, billing error or patient rights remain open to review through the grievance process.',
        'अनुपस्थिति और प्राप्त सेवा',
        'अनुपस्थिति अस्पताल के उपस्थिति नियमों के अनुसार दर्ज होती है। इस दस्तावेज़ में अलग अनुपस्थिति प्रतिशत नहीं है। रिसेप्शन और बिलिंग नीति तथा मुलाकात के तथ्य से पात्रता देखते हैं। पहले मिल चुके परामर्श या सेवा का भुगतान केवल मुलाकात रद्द करने से स्वतः वापस नहीं होता; गुणवत्ता, बिलिंग त्रुटि या रोगी अधिकार की शिकायत समीक्षा के लिए खुली रहती है।',
      ),
      section(
        'payment-errors',
        'Duplicate debits, failed transactions and late captures',
        'If money was debited but the payment or booking is pending, check its status and contact support with the provider reference through a secure channel. Do not share a PIN, OTP or full card details. Failed attempts, duplicate captures and late payment confirmations are reconciled individually. An extra capture does not pay the invoice twice. Payment after a hold expires does not automatically restore the old slot; staff review the booking and any refund due. A bank reversal of an unsuccessful payment differs from a hospital-initiated refund.',
        'दोहरे भुगतान, विफल लेनदेन और देर से कैप्चर',
        'राशि कटने पर भी भुगतान या बुकिंग लंबित हो तो स्थिति देखें और सुरक्षित माध्यम से प्रदाता संदर्भ देकर सहायता लें। पिन, ओटीपी या पूरे कार्ड विवरण न दें। विफल प्रयास, दोहरे कैप्चर और देर की पुष्टि का अलग मिलान होता है। अतिरिक्त कैप्चर से चालान दो बार भुगतान नहीं माना जाता। रोक समाप्त होने के बाद भुगतान पुराने समय को स्वतः बहाल नहीं करता; कर्मचारी मुलाकात और देय वापसी देखेंगे। विफल भुगतान का बैंक रिवर्सल और अस्पताल द्वारा धनवापसी अलग हैं।',
      ),
      section(
        'approval',
        'Hospital review, approval and initiation',
        'A cancellation may create a refund request; requested, approved, initiated and credited are different stages. Staff verify the original payment, eligible balance and any exception. The requester and approver are separate where required. Hospital review time depends on verification and unresolved discrepancies. The portal shows the actual stage rather than treating approval as completed payment.',
        'अस्पताल समीक्षा, मंज़ूरी और शुरुआत',
        'रद्दीकरण से वापसी अनुरोध बन सकता है; अनुरोध, मंज़ूरी, शुरुआत और खाते में जमा अलग चरण हैं। कर्मचारी मूल भुगतान, पात्र शेष और अपवाद जाँचते हैं। आवश्यक होने पर अनुरोधकर्ता और मंज़ूरी देने वाला अलग होते हैं। समीक्षा समय सत्यापन और अनसुलझे अंतर पर निर्भर है। पोर्टल वास्तविक चरण दिखाता है; मंज़ूरी को पूरा भुगतान नहीं मानता।',
      ),
      section(
        'methods',
        'Online and offline refund methods',
        'Enabled online refunds are normally returned through the original payment provider to the original payment method. Offline collections are refunded through an approved hospital process and recorded with the appropriate reference or acknowledgement. Do not give bank details through a public form or to an unverified caller. The system does not initiate a provider refund when that provider is unavailable or unconfigured; staff must communicate the next safe step.',
        'ऑनलाइन और ऑफलाइन वापसी के तरीके',
        'चालू ऑनलाइन वापसी सामान्यतः मूल प्रदाता से मूल भुगतान माध्यम में होती है। ऑफलाइन संग्रह की वापसी स्वीकृत अस्पताल प्रक्रिया से होती है और संदर्भ या पावती दर्ज की जाती है। सार्वजनिक फ़ॉर्म या असत्यापित कॉलर को बैंक विवरण न दें। प्रदाता अनुपलब्ध या कॉन्फ़िगर न हो तो प्रणाली वापसी शुरू नहीं करती; कर्मचारी सुरक्षित अगला कदम बताएँगे।',
      ),
      section(
        'timing',
        'Provider processing and bank-credit timing',
        'Razorpay’s published normal-refund guidance gives an indicative 3–5 working days for Razorpay processing, followed by a further 5–7 working days for the bank to credit the original payment method. Check the current provider information for your payment method. Hospital review before initiation is additional. Bank holidays, payment networks, account restrictions and provider exceptions can affect credit. The hospital cannot guarantee a bank-credit deadline; a provider processing status or credit note alone is not proof that funds reached your account.',
        'प्रदाता प्रक्रिया और बैंक में जमा का समय',
        'रेज़रपे की सामान्य वापसी जानकारी के अनुसार रेज़रपे की प्रक्रिया का सांकेतिक समय 3–5 कार्यदिवस और उसके बाद बैंक में जमा होने का अतिरिक्त समय 5–7 कार्यदिवस है। अपने भुगतान तरीके की वर्तमान प्रदाता जानकारी देखें। शुरुआत से पहले अस्पताल की समीक्षा का समय अलग है। बैंक अवकाश, नेटवर्क, खाते की सीमा और प्रदाता अपवाद से जमा प्रभावित हो सकता है। अस्पताल बैंक जमा की अंतिम तारीख की गारंटी नहीं दे सकता; प्रदाता की स्थिति या क्रेडिट नोट अकेले खाते में राशि आने का प्रमाण नहीं है।',
      ),
      section(
        'tracking',
        'References, failed refunds and support',
        'Manage appointment and the patient billing workspace show available refund status, amount and references. Keep the payment receipt, refund reference and relevant bank entry. If a refund fails or exceeds the indicated estimate, contact the approved billing support contact. Staff check provider status before retrying to avoid a duplicate refund. An unknown outcome remains under review until reconciled; no extra payment is needed to release a refund.',
        'संदर्भ, विफल वापसी और सहायता',
        'अपॉइंटमेंट प्रबंधन और रोगी बिलिंग में उपलब्ध वापसी स्थिति, राशि और संदर्भ दिखते हैं। भुगतान रसीद, वापसी संदर्भ और बैंक प्रविष्टि सुरक्षित रखें। वापसी विफल हो या अनुमान से अधिक समय लगे तो स्वीकृत बिलिंग सहायता से संपर्क करें। दोहरी वापसी रोकने के लिए कर्मचारी पुनः प्रयास से पहले प्रदाता की स्थिति देखते हैं। अस्पष्ट परिणाम मिलान तक समीक्षा में रहता है; वापसी जारी करने के लिए अतिरिक्त भुगतान आवश्यक नहीं है।',
      ),
      section(
        'exceptions',
        'Exceptional circumstances and grievances',
        'For a hospital cancellation, medical emergency, disputed deduction, duplicate charge or other exceptional situation, request a documented review from reception or billing. An authorised exception must preserve the original financial references and approval history. You may challenge an incorrect decision through the approved grievance contact and retain all remedies under applicable law. The hospital must approve the operational cancellation rules, contacts and bilingual policy before publication.',
        'असाधारण स्थिति और शिकायत',
        'अस्पताल रद्दीकरण, चिकित्सा आपात स्थिति, विवादित कटौती, दोहरे शुल्क या अन्य विशेष स्थिति में रिसेप्शन या बिलिंग से दर्ज समीक्षा माँगें। अधिकृत अपवाद में मूल वित्तीय संदर्भ और मंज़ूरी इतिहास सुरक्षित रहना चाहिए। गलत निर्णय की शिकायत स्वीकृत संपर्क पर की जा सकती है और लागू कानून के सभी उपचार बने रहते हैं। प्रकाशन से पहले अस्पताल को परिचालन नियम, संपर्क और द्विभाषी नीति स्वीकृत करनी होगी।',
      ),
    ],
  },
};

export function policyText(doc: PolicyDocument, language: 'en' | 'hi') {
  return doc.sections
    .map(
      (s, i) =>
        `## ${i + 1}. ${language === 'hi' ? s.titleHi : s.title}\n\n${language === 'hi' ? s.textHi : s.text}`,
    )
    .join('\n\n');
}
