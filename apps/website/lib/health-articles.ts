/** Original educational drafts for local preview. Clinical approval is required before publication. */
import { indiaHealthDrafts } from './health-india';
export type HealthSection = {
  id: string;
  title: string;
  paragraphs: string[];
  bullets?: string[];
  sources?: number[];
};
export type HealthEditorial = {
  adviceTitle?: string;
  related?: string[];
  season: 'Winter' | 'Monsoon' | 'Summer' | 'Year-round';
  tags: string[];
  image: string;
  imageAlt: string;
  imageAltHi?: string;
  answer: string;
  sections: HealthSection[];
  warning: string;
  faqs: { question: string; answer: string }[];
  sources: { title: string; url: string }[];
  updated: string;
  status: 'clinical-review-pending';
};
type Draft = {
  slug: string;
  title: string;
  seoTitle?: string;
  summary: string;
  category: string;
  editorial: HealthEditorial;
};
const photo = {
  respiratory: {
    image: '/images/health/respiratory.png',
    imageAlt: 'Water, tissues and a thermometer in a calm home setting; illustrative photograph',
  },
  mosquito: {
    image: '/images/health/mosquito.png',
    imageAlt: 'A bed protected by a mosquito net beside a screened window; illustrative photograph',
  },
  hydration: {
    image: '/images/health/hydration.png',
    imageAlt: 'Drinking water, a covered jug and a plain rehydration sachet; illustrative photograph',
  },
  wellbeing: {
    image: '/images/health/wellbeing.png',
    imageAlt: 'An Indian woman walking in a green park in morning light; illustrative photograph',
  },
  skin: {
    image: '/images/health/skin.png',
    imageAlt: 'Fresh towels, clean socks and sandals arranged on a tiled surface; illustrative photograph',
  },
  fever: {
    image: '/images/health/fever.png',
    imageAlt: 'A digital thermometer and symptom notebook on a bedside table; illustrative photograph',
  },
  chikungunya: {
    image: '/images/health/chikungunya.png',
    imageAlt: 'An adult supporting a sore wrist while resting at home; illustrative photograph',
  },
  malaria: {
    image: '/images/health/malaria.png',
    imageAlt: 'A healthcare professional preparing a sealed malaria testing kit; illustrative photograph',
  },
  heat: {
    image: '/images/health/heat.png',
    imageAlt: 'A sunhat and water bottle resting in the shade on a summer day; illustrative photograph',
  },
  children: {
    image: '/images/health/children.png',
    imageAlt:
      'A parent comforting an awake child at home with drinking water nearby; illustrative photograph',
  },
  'blood-pressure': {
    image: '/images/health/blood-pressure.png',
    imageAlt: 'A healthcare professional fitting an upper-arm blood pressure cuff; illustrative photograph',
  },
  diabetes: {
    image: '/images/health/diabetes.png',
    imageAlt: 'A glucose monitoring kit beside a balanced Indian meal; illustrative photograph',
  },
  covid: {
    image: '/images/health/covid.png',
    imageAlt: 'A mask beside an open window and tissue box; illustrative photograph',
  },
};
const source = (title: string, url: string) => ({ title, url });
const section = (
  id: string,
  title: string,
  paragraphs: string[],
  bullets?: string[],
  sources = [1, 2],
): HealthSection => ({ id, title, paragraphs, bullets, sources });
const draft = (
  slug: string,
  title: string,
  summary: string,
  category: string,
  editorial: Omit<HealthEditorial, 'updated' | 'status'>,
): Draft => ({
  slug,
  title,
  summary,
  category,
  editorial: { ...editorial, updated: '2026-11-29', status: 'clinical-review-pending' },
});

export const healthDrafts: Draft[] = [
  ...indiaHealthDrafts,
  draft(
    'cold-flu-symptoms-home-care',
    'Cold or flu? Symptoms, home care and when to get help',
    'Understand the difference, ease everyday symptoms safely and recognise when a winter illness needs medical attention.',
    'Seasonal health',
    {
      ...photo.respiratory,
      season: 'Winter',
      tags: ['cold', 'flu', 'influenza', 'cough', 'winter', 'सर्दी', 'खांसी'],
      answer:
        'A cold often builds gradually with nose and throat symptoms. Flu can start suddenly with fever, body aches and marked tiredness. Rest and fluids help recovery, but breathing difficulty or chest pain needs prompt assessment.',
      sections: [
        section('symptoms', 'How do cold and flu symptoms differ?', [
          'Both are viral respiratory illnesses, and symptoms can overlap. A cold commonly brings sneezing, a blocked nose and a sore throat. Flu often makes the whole body feel unwell. Symptoms alone cannot reliably distinguish every respiratory infection.',
        ]),
        section(
          'care',
          'What can help at home?',
          [
            'Rest, drink regularly and stay away from others while feverish or too unwell for normal activities. Ask a pharmacist about suitable symptom relief, especially during pregnancy or when taking other medicines.',
          ],
          [
            'Check ingredients before combining cold remedies: some already contain a pain reliever.',
            'Antibiotics do not treat a common cold.',
            'Wash hands, cover coughs and improve room ventilation.',
          ],
        ),
        section('review', 'When should you speak to a doctor?', [
          'Seek advice if symptoms worsen, fever persists or a cough is prolonged. Older adults, pregnant people and those with chronic conditions or reduced immunity should ask for advice early. A clinician can assess whether flu testing or an antiviral is appropriate.',
        ]),
      ],
      warning:
        'Seek urgent help for difficult breathing, chest pain, severe deterioration or unusual drowsiness. Do not wait for an online booking or callback.',
      faqs: [
        {
          question: 'Can antibiotics cure flu?',
          answer:
            'Antibiotics do not treat influenza viruses. A clinician may prescribe a different treatment or investigate a bacterial complication when indicated.',
        },
        {
          question: 'Is there an instant cure for a cold?',
          answer:
            'No established remedy makes a common cold disappear immediately. Symptom relief, rest and time are usually needed; seek advice if the illness is worsening.',
        },
      ],
      sources: [
        source('NHS — Common cold', 'https://www.nhs.uk/conditions/common-cold/'),
        source(
          'WHO — Seasonal influenza',
          'https://www.who.int/news-room/fact-sheets/detail/influenza-(seasonal)',
        ),
      ],
    },
  ),
  draft(
    'fever-in-adults-when-to-see-doctor',
    'Fever in adults: what to check and when to see a doctor',
    'A practical guide to checking temperature, staying hydrated and avoiding assumptions about “viral fever”.',
    'Everyday care',
    {
      ...photo['fever'],
      season: 'Year-round',
      tags: ['fever', 'viral fever', 'temperature', 'बुखार'],
      answer:
        'A fever is generally a temperature of 38°C or above. It is a symptom, not a diagnosis: infections and other causes may need different care. Rest and fluids can help, but a worsening illness needs medical assessment.',
      sections: [
        section(
          'check',
          'Start with the temperature and how you feel',
          [
            'Use a digital thermometer according to its instructions. Note when the fever started, the highest reading and accompanying symptoms. A lower reading does not cancel out concerning symptoms or a strong feeling of being unwell.',
          ],
          undefined,
          [1],
        ),
        section(
          'care',
          'What is reasonable care while arranging advice?',
          [
            'Rest and drink regularly unless your clinician has restricted fluids. Ask about an appropriate fever medicine and follow its instructions. Avoid taking several products with the same ingredient. A tablet reducing the temperature does not identify the cause.',
          ],
          undefined,
          [1],
        ),
        section(
          'cause',
          'Why should “viral fever” not be a self-diagnosis?',
          [
            'Mosquito-borne infections can also begin with fever. Tell the clinician about recent travel, mosquito exposure, rash, joint pain and any bleeding. They will decide which examination or tests are needed. Do not start leftover antibiotics or antimalarial medicines on your own.',
          ],
          undefined,
          [2],
        ),
      ],
      warning:
        'Seek prompt medical help if fever is getting worse or not improving. Breathing difficulty, confusion, collapse or bleeding needs urgent care rather than waiting at home.',
      faqs: [
        {
          question: 'Does every fever need antibiotics?',
          answer:
            'No. Treatment depends on the cause. Antibiotics are not a general fever treatment and should only be used when prescribed for an appropriate infection.',
        },
        {
          question: 'What should I take to a fever consultation?',
          answer:
            'Bring your temperature record, current medicines, relevant previous reports and a short timeline of symptoms, travel and exposures.',
        },
      ],
      sources: [
        source('NHS — Fever in adults', 'https://www.nhs.uk/symptoms/fever-in-adults/'),
        source(
          'WHO — Malaria: symptoms and diagnosis',
          'https://www.who.int/news-room/fact-sheets/detail/malaria',
        ),
      ],
    },
  ),
  draft(
    'dengue-symptoms-warning-signs-prevention',
    'Dengue: symptoms, warning signs and mosquito prevention',
    'Know which symptoms to discuss with a doctor and why a falling fever does not always mean the risk has passed.',
    'Seasonal health',
    {
      ...photo.mosquito,
      season: 'Monsoon',
      tags: ['dengue', 'mosquito', 'monsoon', 'platelets', 'डेंगू'],
      answer:
        'Dengue is a mosquito-borne viral infection. Fever, headache, pain behind the eyes, body aches or a rash can occur. Warning signs may appear as the fever settles, so severe abdominal pain, repeated vomiting or bleeding needs immediate care.',
      sections: [
        section('symptoms', 'What symptoms can dengue cause?', [
          'Dengue can resemble other febrile illnesses. A clinician considers the symptom timeline and exposure, then chooses appropriate tests. A platelet result alone cannot establish the diagnosis or show the whole picture of severity.',
        ]),
        section('care', 'How is dengue managed?', [
          'There is no specific antiviral cure for dengue. Care focuses on monitoring and appropriate fluids; severe disease needs hospital treatment. Ask a clinician about fever relief. Avoid aspirin and ibuprofen when dengue is suspected because they can increase bleeding risk.',
        ]),
        section('prevention', 'Reduce bites and mosquito breeding', [
          'Use a suitable repellent according to its label, cover exposed skin and use window screens. Empty and clean water-holding containers and keep stored water covered. Dengue-carrying mosquitoes also bite during the day, so night-time measures alone are insufficient.',
        ]),
      ],
      warning:
        'Go for urgent care for severe abdominal pain, repeated vomiting, blood in vomit or stool, bleeding gums, rapid breathing or marked restlessness/weakness—even if the fever has fallen.',
      faqs: [
        {
          question: 'Does the fever going away mean dengue is over?',
          answer:
            'Not necessarily. Important warning signs can develop around the time fever improves. Continue the monitoring plan and act on worsening symptoms.',
        },
        {
          question: 'Can a food or juice cure dengue?',
          answer:
            'No food or juice replaces clinical monitoring and appropriate treatment. Do not delay medical care while trying a claimed platelet-boosting remedy.',
        },
      ],
      sources: [
        source('WHO — Dengue', 'https://www.who.int/news-room/fact-sheets/detail/dengue-and-severe-dengue'),
        source('CDC — Dengue symptoms and testing', 'https://www.cdc.gov/dengue/signs-symptoms/index.html'),
      ],
    },
  ),
  draft(
    'chikungunya-joint-pain-recovery',
    'Chikungunya: fever, joint pain and recovery',
    'Understand the overlap with dengue and how to approach persistent joint pain after an infection.',
    'Seasonal health',
    {
      ...photo['chikungunya'],
      season: 'Monsoon',
      tags: ['chikungunya', 'joint pain', 'mosquito', 'चिकनगुनिया'],
      answer:
        'Chikungunya is a mosquito-borne viral illness often associated with fever and significant joint pain. Care is supportive; joint symptoms can last beyond the initial illness. A clinician should distinguish it from dengue before selecting pain medicines.',
      sections: [
        section('symptoms', 'What might chikungunya feel like?', [
          'Alongside fever and joint pain, some people develop joint swelling, rash, headache or fatigue. Dengue and other infections can look similar. An examination and appropriately timed testing may be needed.',
        ]),
        section('care', 'How are symptoms treated safely?', [
          'There is no specific antiviral treatment for chikungunya. Rest, fluids and an individual symptom-control plan are the usual approach. Do not self-start aspirin or anti-inflammatory painkillers while dengue remains possible.',
        ]),
        section('recovery', 'What if joint pain continues?', [
          'Persistent pain or difficulty with everyday activity deserves follow-up. A clinician may adjust treatment or recommend physiotherapy. Recovery varies: avoid advertisements promising a fixed-time cure. Tell the clinician how pain affects walking, sleep and daily tasks.',
        ]),
        section('prevention', 'How can further bites be avoided?', [
          'Use repellent and screens, cover skin and remove standing water. Preventing bites during illness also helps interrupt mosquito transmission. Older adults, newborns and people with underlying illness need a lower threshold for assessment.',
        ]),
      ],
      warning:
        'Get urgent help for bleeding, severe abdominal pain, breathing difficulty, confusion or inability to drink. Do not assume these are simply part of joint-pain recovery.',
      faqs: [
        {
          question: 'Is chikungunya the same as dengue?',
          answer:
            'No. They are different viral infections that can share mosquitoes and symptoms. A clinician may investigate both.',
        },
        {
          question: 'Can joint pain last after the fever?',
          answer:
            'Yes. It can persist for weeks or longer in some people. Follow-up can help assess ongoing symptoms and plan safe rehabilitation.',
        },
      ],
      sources: [
        source('WHO — Chikungunya', 'https://www.who.int/news-room/fact-sheets/detail/chikungunya'),
        source(
          'CDC — Chikungunya treatment and prevention',
          'https://www.cdc.gov/chikungunya/hcp/treatment-prevention/index.html',
        ),
      ],
    },
  ),
  draft(
    'malaria-fever-testing-treatment',
    'Malaria: why fever and chills need timely testing',
    'Malaria is treatable, but delaying assessment can be dangerous. Learn what to report and how to reduce bites.',
    'Seasonal health',
    {
      ...photo['malaria'],
      season: 'Monsoon',
      tags: ['malaria', 'fever', 'chills', 'mosquito', 'मलेरिया'],
      answer:
        'Malaria is a parasitic infection transmitted by infected mosquitoes. Fever, chills and headache can be early signs. Prompt testing and the right prescribed antimalarial treatment matter; home remedies cannot clear the infection.',
      sections: [
        section('symptoms', 'Which symptoms should prompt assessment?', [
          'Malaria can initially look like other infections. Do not wait for a predictable pattern of fever. Tell a clinician about travel or residence in a malaria-risk area and when symptoms began.',
        ]),
        section('testing', 'Why are tests and the full prescription important?', [
          'A blood test helps establish whether malaria is present. Treatment depends on the parasite, severity and patient factors, including pregnancy. Take the complete prescribed course and attend follow-up as advised. Do not share someone else’s antimalarial tablets.',
        ]),
        section('prevention', 'What helps prevent malaria?', [
          'Avoid mosquito bites with appropriate repellent, protective clothing and bed nets. Ask for travel-specific prevention advice before visiting a risk area. Medicines used for prevention differ from treatment and are not a reason to ignore symptoms.',
        ]),
      ],
      warning:
        'Confusion, seizures, breathing difficulty, yellow eyes, dark urine or profound weakness requires emergency assessment. Malaria can become severe rapidly.',
      faqs: [
        {
          question: 'Can malaria be cured?',
          answer:
            'It is treatable with appropriate antimalarial medicines. Diagnosis, medicine choice and completion of treatment should be supervised by a clinician.',
        },
        {
          question: 'Can symptoms alone confirm malaria?',
          answer:
            'No. Fever and chills have several possible causes. Seek assessment and the tests recommended for your situation.',
        },
      ],
      sources: [
        source('WHO — Malaria', 'https://www.who.int/news-room/fact-sheets/detail/malaria'),
        source('NHS — Malaria', 'https://www.nhs.uk/conditions/malaria/'),
      ],
    },
  ),
  draft(
    'diarrhoea-ors-dehydration-care',
    'Diarrhoea and dehydration: fluids, ORS and warning signs',
    'A clear guide to replacing lost fluids, using packaged ORS correctly and recognising dehydration.',
    'Everyday care',
    {
      ...photo.hydration,
      season: 'Monsoon',
      tags: ['diarrhoea', 'loose motions', 'ORS', 'vomiting', 'dehydration', 'दस्त'],
      answer:
        'With diarrhoea, the immediate priority is preventing dehydration. Small, frequent drinks and correctly prepared oral rehydration solution (ORS) can replace lost fluid and salts. Inability to keep fluids down, blood in stool or marked drowsiness needs medical care.',
      sections: [
        section('fluids', 'How should packaged ORS be used?', [
          'Mix the whole sachet with exactly the amount of safe water stated on that packet. Do not guess the dilution or add extra salt or sugar. Follow the packet’s storage and disposal instructions; sachets are not all the same size.',
        ]),
        section('food', 'What about food and children’s feeds?', [
          'Take small sips if nausea makes drinking difficult. Eat when able and continue breastfeeding. Do not dilute infant formula. A child with diarrhoea needs age-appropriate advice; a clinician may recommend additional treatment such as zinc.',
        ]),
        section('prevention', 'How can spread be reduced?', [
          'Wash hands with soap after using the toilet and before preparing food. Use safe drinking water and hygienic food storage. Do not prepare food for others while actively unwell. Avoid giving children anti-diarrhoeal medicines without medical advice.',
        ]),
      ],
      warning:
        'Seek urgent help for very little urine, unusual sleepiness, inability to drink, persistent vomiting, severe abdominal pain or blood in stool. Babies and frail older adults can dehydrate quickly.',
      faqs: [
        {
          question: 'Is a soft drink the same as ORS?',
          answer:
            'No. ORS has a specific balance of salts and glucose. Sugary fizzy drinks and fruit juice can make diarrhoea worse.',
        },
        {
          question: 'Does every case need antibiotics?',
          answer:
            'No. Causes differ, and many episodes do not need antibiotics. A clinician decides whether tests or targeted treatment are appropriate.',
        },
      ],
      sources: [
        source(
          'WHO — Diarrhoeal disease',
          'https://www.who.int/news-room/fact-sheets/detail/diarrhoeal-disease',
        ),
        source('NHS — Diarrhoea and vomiting', 'https://www.nhs.uk/symptoms/diarrhoea-and-vomiting/'),
      ],
    },
  ),
  draft(
    'heat-exhaustion-heatstroke-first-aid',
    'Heat exhaustion or heatstroke? What to do first',
    'Know how to cool someone safely and which signs make heat illness an emergency.',
    'Seasonal health',
    {
      ...photo['heat'],
      season: 'Summer',
      tags: ['heat', 'heatstroke', 'summer', 'dehydration', 'लू'],
      answer:
        'Move someone with heat exhaustion to a cool place, loosen unnecessary clothing and cool their skin. Offer drinks only if they are fully alert and can swallow safely. Confusion, seizures or collapse may mean heatstroke and need emergency help.',
      sections: [
        section('signs', 'What are the early signs?', [
          'Heat exhaustion may cause heavy sweating, dizziness, headache, nausea, thirst and cramps. Children, older adults, pregnant people and those with long-term illness may be especially vulnerable.',
        ]),
        section('cooling', 'What can you do while getting help?', [
          'Move into shade or a cooler room. Use cool water on the skin and fan the person; wrapped cold packs may help. Stay with them and monitor their response. Do not force fluids into someone who is confused, unconscious or unable to swallow.',
        ]),
        section('prevention', 'Plan activity around the heat', [
          'Choose cooler times for outdoor work, take shade breaks and keep drinking water accessible. Wear light, loose clothing. Check on people who live alone. If fluid intake is restricted for a medical condition, ask for an individual hot-weather plan.',
        ]),
      ],
      warning:
        'Call local emergency services for confusion, seizures, collapse or suspected heatstroke. Also seek emergency help if the person remains unwell after about 30 minutes of cooling and fluids. Continue cooling while help is arranged.',
      faqs: [
        {
          question: 'Does heatstroke always mean no sweating?',
          answer:
            'No. Do not use sweating alone to rule it out. Changes in consciousness or severe illness after heat exposure are emergency signs.',
        },
        {
          question: 'Can I wait for a clinic appointment?',
          answer:
            'Suspected heatstroke needs emergency treatment. An online appointment or callback is not the appropriate first step.',
        },
      ],
      sources: [
        source(
          'NHS — Heat exhaustion and heatstroke',
          'https://www.nhs.uk/conditions/heat-exhaustion-heatstroke/',
        ),
        source(
          'NHS — Coping in hot weather',
          'https://www.nhs.uk/live-well/seasonal-health/heatwave-how-to-cope-in-hot-weather/',
        ),
      ],
    },
  ),
  draft(
    'allergy-sneezing-runny-nose-care',
    'Repeated sneezing and itchy eyes: could it be an allergy?',
    'Understand allergic rhinitis, common triggers and when symptoms deserve a review.',
    'Everyday care',
    {
      ...photo.wellbeing,
      season: 'Year-round',
      tags: ['allergy', 'hay fever', 'sneezing', 'dust', 'rhinitis', 'एलर्जी'],
      answer:
        'Allergic rhinitis can cause sneezing, an itchy or runny nose and watery eyes after exposure to pollen, dust mites or other triggers. Identifying triggers and choosing appropriate treatment can help; repeated symptoms are not automatically a recurring infection.',
      sections: [
        section('patterns', 'Look for a pattern, not just a season', [
          'Symptoms may start soon after contact with an allergen and recur in a particular place or activity. Pollen, house dust mites, animal dander and mould can be triggers. Local pollen timing varies, so an overseas seasonal calendar is not a guide to Sasaram.',
        ]),
        section('relief', 'What may help?', [
          'A pharmacist or clinician can advise on suitable antihistamines or nasal treatments. Explain pregnancy, other medicines and any asthma. Reducing exposure to a known trigger may help; cleaning routines should avoid raising unnecessary dust.',
        ]),
        section('review', 'When is a consultation useful?', [
          'Arrange a review if symptoms affect sleep, school or work, treatment is ineffective or the cause is unclear. Wheezing or worsening asthma symptoms need prompt advice. Do not repeatedly use decongestant sprays beyond their instructions.',
        ]),
      ],
      warning:
        'Breathing difficulty or swelling of the mouth, tongue or throat can be an emergency. Seek immediate help rather than treating it as ordinary hay fever.',
      faqs: [
        {
          question: 'Are allergies contagious?',
          answer:
            'Allergic rhinitis is a reaction to a trigger and is not spread person to person like a cold.',
        },
        {
          question: 'Is there a permanent home cure?',
          answer:
            'There is no universal home cure. Trigger control and an appropriate treatment plan can reduce symptoms; persistent problems deserve assessment.',
        },
      ],
      sources: [
        source('NHS — Allergic rhinitis', 'https://www.nhs.uk/conditions/allergic-rhinitis/'),
        source('NHS — Hay fever', 'https://www.nhs.uk/conditions/hay-fever/'),
        source('NHS — Anaphylaxis: emergency symptoms', 'https://www.nhs.uk/conditions/anaphylaxis/'),
      ],
    },
  ),
  draft(
    'children-cough-cold-fever-warning-signs',
    'Coughs and colds in children: comfort, care and red flags',
    'Age matters. Learn which simple measures may help and which symptoms need urgent paediatric assessment.',
    'Children’s health',
    {
      ...photo['children'],
      season: 'Winter',
      tags: ['children', 'baby', 'cough', 'cold', 'fever', 'बच्चे'],
      answer:
        'Many childhood coughs accompany viral colds. Fluids, usual feeds and appropriate comfort measures can help. Breathing difficulty, poor feeding, dehydration or unusual drowsiness needs assessment; a young baby with fever should be checked urgently.',
      sections: [
        section('comfort', 'What can parents do at home?', [
          'Offer regular drinks and continue breastfeeding. Ask about saline nose drops for a blocked nose. Monitor breathing, feeding, wet nappies and responsiveness rather than temperature alone. Never expose a child to a bowl of hot steam.',
        ]),
        section('medicines', 'Why should medicine be age-specific?', [
          'Do not give adult cold preparations to a child. Over-the-counter cough and cold remedies are generally unsuitable for children under six unless a clinician or pharmacist advises them. Honey is not suitable for babies under one year. Follow age and weight instructions for any recommended medicine.',
        ]),
        section('fever', 'When does fever need an urgent check?', [
          'A baby under three months with a temperature of 38°C or more needs urgent medical assessment. Babies aged three to six months with 39°C or more also need prompt advice. Seek help sooner whenever a child looks seriously unwell.',
        ]),
      ],
      warning:
        'Seek emergency help for laboured breathing, blue/grey lips, a child who is hard to wake, a first seizure or a non-fading rash. These signs need action regardless of the temperature reading.',
      faqs: [
        {
          question: 'Should a child’s cough always be stopped?',
          answer:
            'Not every cough needs a cough medicine. The cause, age and overall condition matter. Get advice for persistent or worsening symptoms.',
        },
        {
          question: 'Can I use leftover antibiotics?',
          answer:
            'No. A clinician should decide if antibiotics are needed. Most colds are viral, and another person’s prescription may be inappropriate.',
        },
      ],
      sources: [
        source(
          'NHS — Colds and coughs in children',
          'https://www.nhs.uk/baby/health/colds-coughs-and-ear-infections-in-children/',
        ),
        source('NHS — Fever in children', 'https://www.nhs.uk/symptoms/fever-in-children/'),
      ],
    },
  ),
  draft(
    'ringworm-fungal-skin-infection-care',
    'Ringworm and itchy fungal rashes: treatment and daily care',
    'Why correct diagnosis matters, how antifungals are used and why a steroid cream can make the problem worse.',
    'Everyday care',
    {
      ...photo.skin,
      season: 'Year-round',
      tags: ['ringworm', 'fungal', 'skin', 'itching', 'tinea', 'दाद'],
      answer:
        'Ringworm is a fungal infection, despite its name. It can cause an itchy, scaly rash, but other skin conditions can look similar. Appropriate antifungal treatment helps; steroid creams can worsen an undiagnosed fungal infection.',
      sections: [
        section('recognise', 'What does ringworm look like?', [
          'A rash may be circular, scaly or itchy, and its colour varies with skin tone. The scalp, feet, groin and nails can also be affected. A photograph or the shape of a rash alone cannot confirm the diagnosis.',
        ]),
        section('treatment', 'How should treatment be approached?', [
          'Ask a clinician or pharmacist about the right antifungal for the affected site. Scalp or nail disease may need prescribed treatment. Use the medicine for the directed duration even if the rash improves earlier. Avoid steroid-containing combination creams unless specifically prescribed after diagnosis.',
        ]),
        section('hygiene', 'Which daily habits reduce spread?', [
          'Keep skin clean and dry, change damp clothing and avoid sharing towels. Wash bedding and clothing regularly. Seek advice if treatment fails, the rash spreads, the scalp is involved or you have diabetes or reduced immunity.',
        ]),
      ],
      warning:
        'A rapidly worsening rash with fever, significant pain, swelling or illness needs prompt medical assessment. Do not keep trying stronger creams without a diagnosis.',
      faqs: [
        {
          question: 'Is ringworm caused by a worm?',
          answer: 'No. It is caused by fungi; the name refers to the appearance some skin lesions develop.',
        },
        {
          question: 'Can I stop cream when itching settles?',
          answer:
            'Follow the prescribed or labelled duration. Stopping early may leave infection incompletely treated. Ask for review if it is not improving.',
        },
      ],
      sources: [
        source('NHS — Ringworm', 'https://www.nhs.uk/conditions/ringworm/'),
        source('CDC — Ringworm treatment', 'https://www.cdc.gov/ringworm/treatment/index.html'),
      ],
    },
  ),
  draft(
    'high-blood-pressure-checks-daily-care',
    'High blood pressure: why checks matter even when you feel well',
    'Understand symptom-free hypertension, follow-up readings and everyday changes that support treatment.',
    'Long-term health',
    {
      ...photo['blood-pressure'],
      season: 'Year-round',
      tags: ['blood pressure', 'hypertension', 'BP', 'heart', 'बीपी'],
      answer:
        'High blood pressure often has no symptoms. A proper measurement and clinical follow-up are needed to identify it. Healthy habits and prescribed treatment reduce risk; feeling well is not a reason to stop blood-pressure medicine.',
      sections: [
        section('checks', 'Why is one reading not the whole story?', [
          'A clinician may recommend repeat readings, home measurements or ambulatory monitoring. Bring a dated record and your medicine list. Ask how to use the cuff and which target applies to you; targets depend on the setting and your health.',
        ]),
        section('habits', 'What changes can support control?', [
          'Reduce excess salt, choose a balanced diet, be physically active as appropriate and avoid tobacco. Discuss weight and alcohol with your clinician where relevant. Practical changes should fit your usual meals and routine rather than rely on a special “BP cure”.',
        ]),
        section('medicines', 'Keep the treatment plan under review', [
          'Take prescribed medicines as directed. Report dizziness or other side effects so the plan can be adjusted safely. Do not stop or change doses because a single reading looks normal. Regular review also considers heart, kidney and other health risks.',
        ]),
      ],
      warning:
        'Chest pain, difficulty breathing, new weakness, confusion or major visual changes needs urgent assessment. Very high blood pressure with symptoms may be an emergency.',
      faqs: [
        {
          question: 'Can I tell my blood pressure from a headache?',
          answer:
            'No. Symptoms are unreliable; many people with hypertension feel well. Measurement is needed.',
        },
        {
          question: 'Do lifestyle changes replace every prescription?',
          answer:
            'Not necessarily. They support treatment, while the need for medicines is individual. Make changes with the clinician managing your care.',
        },
      ],
      sources: [
        source('WHO — Hypertension', 'https://www.who.int/news-room/fact-sheets/detail/hypertension'),
        source('NHS — High blood pressure', 'https://www.nhs.uk/conditions/high-blood-pressure/'),
      ],
    },
  ),
  draft(
    'diabetes-early-signs-testing-daily-care',
    'Diabetes: early signs, testing and everyday care',
    'Know which changes to report and why blood tests and an individual care plan matter more than a quick-fix claim.',
    'Long-term health',
    {
      ...photo['diabetes'],
      season: 'Year-round',
      tags: ['diabetes', 'blood sugar', 'glucose', 'thirst', 'शुगर', 'मधुमेह'],
      answer:
        'Persistent thirst, frequent urination, tiredness or unexplained weight loss can be signs of diabetes. Some people have few symptoms. Diagnosis needs appropriate blood tests, and treatment depends on the type of diabetes and individual health needs.',
      sections: [
        section('signs', 'Which changes deserve a check?', [
          'Tell a clinician about new thirst, frequent urination, blurred vision or weight loss. Symptoms in a child need urgent assessment. Do not assume diabetes only affects older adults or people with a particular body size.',
        ]),
        section('types', 'Why does the type of diabetes matter?', [
          'Type 1 diabetes requires insulin and cannot currently be prevented. Type 2 diabetes and diabetes in pregnancy need different assessment and management. A clinician interprets tests and explains the plan rather than diagnosing from one symptom or a social-media checklist.',
        ]),
        section('care', 'What belongs in a long-term care plan?', [
          'Discuss food, appropriate activity, medicines and the monitoring you actually need. Regular review may include blood pressure, eyes, kidneys and feet. Do not replace prescribed treatment with supplements or a claimed herbal cure. Ask how illness, fasting or travel may affect your plan.',
        ]),
      ],
      warning:
        'Marked drowsiness, repeated vomiting or rapid/deep breathing with suspected diabetes needs emergency assessment. New diabetes symptoms in a child require urgent medical advice.',
      faqs: [
        {
          question: 'Can avoiding sugar alone cure diabetes?',
          answer:
            'Diabetes is more complex than eating sugar. Nutrition is one part of care; medicines and monitoring may still be essential.',
        },
        {
          question: 'Can I have diabetes without symptoms?',
          answer:
            'Yes, particularly with type 2 diabetes. Discuss testing based on your risks rather than waiting to feel unwell.',
        },
      ],
      sources: [
        source('WHO — Diabetes', 'https://www.who.int/news-room/fact-sheets/detail/diabetes'),
        source('NHS — Diabetes', 'https://www.nhs.uk/conditions/diabetes/'),
        source('NHS — Diabetic ketoacidosis', 'https://www.nhs.uk/conditions/diabetic-ketoacidosis/'),
      ],
    },
  ),
  draft(
    'covid-19-symptoms-care-prevention',
    'COVID-19: symptoms, sensible precautions and when to seek care',
    'A practical overview of respiratory symptoms, protecting vulnerable people and getting timely treatment advice.',
    'Seasonal health',
    {
      ...photo['covid'],
      season: 'Year-round',
      tags: ['covid', 'coronavirus', 'viral', 'respiratory', 'कोविड'],
      answer:
        'COVID-19 can resemble a cold or flu, and symptoms alone cannot reliably distinguish them. Rest, avoid exposing others while unwell and seek early advice if you are at higher risk. Breathing difficulty or severe deterioration needs urgent care.',
      sections: [
        section('symptoms', 'What symptoms can occur?', [
          'Fever, cough, sore throat, tiredness and other cold-like symptoms can occur. Follow current local public-health advice about testing and staying away from others. A negative test does not override serious symptoms.',
        ]),
        section('protection', 'How can you protect people around you?', [
          'Improve ventilation, cover coughs and clean your hands. Avoid close contact with vulnerable people while ill. A well-fitting mask can add protection when contact cannot be avoided. Vaccine advice depends on current eligibility and individual risk.',
        ]),
        section('treatment', 'Who should ask for treatment advice early?', [
          'Older adults, pregnant people and people with long-term illness or reduced immunity should seek prompt advice. A clinician can assess whether specific treatment is suitable; some treatments must start early and may interact with other medicines. Antibiotics do not treat the virus itself.',
        ]),
      ],
      warning:
        'Seek emergency help for severe breathing difficulty, persistent chest pain, new confusion or difficulty staying awake. Do not wait for test results or an online appointment.',
      faqs: [
        {
          question: 'Can symptoms prove that I have COVID-19?',
          answer:
            'No. Several respiratory infections overlap. A clinician may recommend testing based on your symptoms, exposures and current guidance.',
        },
        {
          question: 'Should everyone take an antiviral?',
          answer:
            'No. Eligibility, timing, kidney function and medicine interactions matter. A clinician should make that decision.',
        },
      ],
      sources: [
        source(
          'WHO — COVID-19',
          'https://www.who.int/news-room/fact-sheets/detail/coronavirus-disease-(covid-19)',
        ),
        source(
          'NHS — COVID-19 symptoms',
          'https://www.nhs.uk/conditions/covid-19/covid-19-symptoms-and-what-to-do/',
        ),
        source(
          'NHS — COVID-19 treatments',
          'https://www.nhs.uk/conditions/covid-19/treatments-for-covid-19/',
        ),
      ],
    },
  ),
];

export function editorialBody(e: HealthEditorial) {
  return [
    e.answer,
    ...e.sections.flatMap((s) => [`## ${s.title}`, ...s.paragraphs, ...(s.bullets || [])]),
    `## ${e.adviceTitle || 'When to get urgent help'}`,
    e.warning,
    ...e.faqs.flatMap((f) => [`## ${f.question}`, f.answer]),
    '## Sources',
    ...e.sources.map((s) => `${s.title}: ${s.url}`),
  ].join('\n\n');
}

export const healthSeoTitles: Record<string, string> = {
  'cold-flu-symptoms-home-care': 'Cold vs flu: symptoms, care and warning signs',
  'fever-in-adults-when-to-see-doctor': 'Fever in adults: care and when to see a doctor',
  'dengue-symptoms-warning-signs-prevention': 'Dengue symptoms, warning signs and prevention',
  'chikungunya-joint-pain-recovery': 'Chikungunya: symptoms, joint pain and recovery',
  'malaria-fever-testing-treatment': 'Malaria: symptoms, testing and treatment',
  'diarrhoea-ors-dehydration-care': 'Diarrhoea care: ORS and dehydration warning signs',
  'heat-exhaustion-heatstroke-first-aid': 'Heat exhaustion and heatstroke: what to do',
  'allergy-sneezing-runny-nose-care': 'Allergic rhinitis: symptoms, triggers and care',
  'children-cough-cold-fever-warning-signs': 'Children’s coughs and colds: care and red flags',
  'ringworm-fungal-skin-infection-care': 'Ringworm: antifungal treatment and skin care',
  'high-blood-pressure-checks-daily-care': 'High blood pressure: checks and daily care',
  'diabetes-early-signs-testing-daily-care': 'Diabetes: early symptoms, testing and daily care',
  'covid-19-symptoms-care-prevention': 'COVID-19 symptoms, precautions and treatment advice',
};
