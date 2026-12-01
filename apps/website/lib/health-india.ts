import type { HealthEditorial, HealthSection } from './health-articles';

type IndiaGuide = {
  slug: string;
  title: string;
  seoTitle: string;
  summary: string;
  category: string;
  editorial: HealthEditorial;
};
const ref = (title: string, url: string) => ({ title, url });
const section = (
  id: string,
  title: string,
  paragraphs: string[],
  bullets?: string[],
  sources = [1, 2],
): HealthSection => ({ id, title, paragraphs, bullets, sources });
const indiaDiet = ref(
  'FAO — Food-based dietary guidelines: India',
  'https://www.fao.org/nutrition/education/dietary-guidelines/regions/india/en/',
);
const guide = (
  slug: string,
  title: string,
  seoTitle: string,
  summary: string,
  category: string,
  image: string,
  imageAlt: string,
  content: Omit<HealthEditorial, 'image' | 'imageAlt' | 'updated' | 'status'>,
): IndiaGuide => ({
  slug,
  title,
  seoTitle,
  summary,
  category,
  editorial: {
    ...content,
    image: `/images/health/${image}.png`,
    imageAlt: `${imageAlt}; illustrative photograph`,
    updated: '2026-12-01',
    status: 'clinical-review-pending',
  },
});

export const indiaHealthDrafts: IndiaGuide[] = [
  guide(
    'balanced-indian-plate-everyday-meals',
    'A balanced Indian plate: everyday meals without a complicated diet',
    'Balanced Indian meals: a practical plate guide',
    'Build variety into familiar meals with dal, vegetables, grains, curd and seasonal fruit—without buying expensive “superfoods”.',
    'Food & nutrition',
    'indian-balanced-plate',
    'A varied Indian lunch with grains, dal, vegetables and curd',
    {
      season: 'Year-round',
      tags: ['balanced diet', 'Indian food', 'thali', 'dal', 'sattu', 'nutrition', 'खाना', 'संतुलित आहार'],
      answer:
        'A balanced diet comes from variety across the day: vegetables and fruit, grains, pulses or another protein source, and suitable dairy or alternatives. Familiar Indian foods can meet these needs; one special ingredient cannot replace the whole pattern.',
      sections: [
        section('build-meal', 'What belongs in a regular meal?', [
          'Start with the foods your household already eats. Pair rice, roti or millet with dal, beans, eggs or another suitable protein, then add vegetables. Plain curd and seasonal fruit can contribute variety. The quantities should reflect age, activity, appetite and medical needs rather than a universal plate photograph.',
        ]),
        section('local-foods', 'How can this work in Bihar and north Indian homes?', [
          'Dal, chana, unsweetened sattu, seasonal saag, vegetables and curd are practical examples—not a prescribed daily menu. Litti or another favourite food can fit within a varied pattern; consider portions, preparation and what accompanies it rather than labelling a regional cuisine “good” or “bad”.',
        ]),
        section(
          'small-changes',
          'Start with one change you can maintain',
          [
            'A useful first step is to add a vegetable or pulse dish to a grain-heavy meal. Plan a simple breakfast and keep an affordable fruit or suitable snack available. Home cooking also gives you more control over added oil, sugar and salt.',
          ],
          [
            'Choose seasonal produce that is available and affordable.',
            'Use a mix of foods over the week instead of chasing one “immunity food”.',
            'Discuss persistent low appetite or unexplained weight change with a clinician.',
          ],
        ),
      ],
      adviceTitle: 'When to ask for individual nutrition advice',
      warning:
        'Children, pregnancy, frailty, kidney disease, diabetes and food allergies can change dietary needs. A generic plate guide does not replace an individual plan.',
      faqs: [
        {
          question: 'Must I stop eating rice or roti?',
          answer:
            'Not automatically. Portion size, grain choice and the balance of the meal matter. An individual medical plan may recommend specific amounts.',
        },
        {
          question: 'Are expensive imported foods necessary?',
          answer:
            'No. A varied diet can use locally available grains, pulses, vegetables and fruit. Choose foods that fit your needs and budget.',
        },
      ],
      related: [
        'vegetarian-protein-indian-foods',
        'salt-namkeen-pickles-blood-pressure',
        'diabetes-early-signs-testing-daily-care',
      ],
      sources: [
        indiaDiet,
        ref('WHO — Healthy diet', 'https://www.who.int/news-room/fact-sheets/detail/healthy-diet'),
      ],
    },
  ),
  guide(
    'packaged-food-labels-ultra-processed-snacks',
    'Packaged foods: reading labels and choosing better everyday snacks',
    'Packaged food labels and ultra-processed snacks',
    'Look beyond “healthy”, “multigrain” and “baked” claims to compare ingredients, serving sizes, sugar, salt and saturated fat.',
    'Food & nutrition',
    'packaged-food-labels',
    'An adult comparing two unbranded food packets',
    {
      season: 'Year-round',
      tags: ['packaged food', 'ultra processed', 'junk food', 'biscuits', 'labels', 'snacks', 'पैकेट खाना'],
      answer:
        'Packaging alone does not make a food unhealthy. Compare the nutrition panel, ingredients and portion you actually eat. Reduce frequent snacks high in salt, sugar or saturated fat, while recognising that some processed foods can be useful parts of a balanced diet.',
      sections: [
        section('processing', 'Are all processed foods the same?', [
          'No. Processing includes useful steps such as pasteurising milk or freezing vegetables. Many highly processed snacks are energy-dense and high in salt, sugar or saturated fat, but the processing label alone does not tell you the nutritional value of every product.',
        ]),
        section(
          'compare',
          'How should you compare two packets?',
          [
            'Compare like-for-like amounts, such as the information per 100 grams, before looking at the serving size. Then consider how much you normally eat: a packet may contain several labelled servings. Check ingredients and allergen information as well as nutrient numbers.',
          ],
          [
            'A “baked” snack may still be salty.',
            '“Multigrain” does not automatically mean high in whole grains or low in sugar.',
            'A front-of-pack claim should not replace reading the full panel.',
          ],
        ),
        section('swaps', 'What can replace a daily packet habit?', [
          'Depending on age and allergies, options include fruit, plain curd, roasted chana or unsalted nuts. Keep enjoyable foods in perspective: frequency and portions matter more than guilt about a single snack. A realistic shopping plan is easier to maintain than banning every packaged item.',
        ]),
      ],
      adviceTitle: 'When general snack advice needs adapting',
      warning:
        'Young children need age-appropriate foods to reduce choking risk. People with allergies, swallowing difficulties or a prescribed diet should check suitability before trying substitutes.',
      faqs: [
        {
          question: 'Does “no added sugar” mean sugar-free?',
          answer:
            'No. A product may still contain naturally occurring sugars. Read the nutrition panel and ingredients rather than relying on the claim alone.',
        },
        {
          question: 'Do all ultra-processed foods have to be banned?',
          answer:
            'No single label describes the whole diet. Prioritise overall nutritional quality and reduce frequently eaten foods high in salt, sugar or saturated fat.',
        },
      ],
      related: [
        'sugary-drinks-chai-jaggery-habits',
        'salt-namkeen-pickles-blood-pressure',
        'balanced-indian-plate-everyday-meals',
      ],
      sources: [
        ref(
          'NHS — Processed foods',
          'https://www.nhs.uk/live-well/eat-well/how-to-eat-a-balanced-diet/what-are-processed-foods/',
        ),
        ref(
          'NHS — Food labels',
          'https://www.nhs.uk/live-well/eat-well/food-guidelines-and-food-labels/how-to-read-food-labels/',
        ),
      ],
    },
  ),
  guide(
    'sugary-drinks-chai-jaggery-habits',
    'Sweet chai, soft drinks and jaggery: small changes to daily sugar habits',
    'Sugar habits: chai, soft drinks and jaggery',
    'Understand how sweetened drinks add up and why honey or jaggery is not an unrestricted alternative to sugar.',
    'Food & nutrition',
    'sugary-drinks',
    'Water and plain tea beside a small portion of jaggery',
    {
      season: 'Year-round',
      tags: ['sugar', 'chai', 'jaggery', 'gur', 'honey', 'soft drinks', 'juice', 'चीनी', 'गुड़'],
      answer:
        'Repeated sweetened drinks can contribute a lot of added sugar without making a meal more balanced. Cutting back gradually is practical. Honey and jaggery still contribute sugars; replacing table sugar with them does not make unlimited amounts healthy.',
      sections: [
        section('notice', 'Notice the pattern across your whole day', [
          'Think about teaspoons added to several cups of chai, sweet lassi, fizzy drinks, sweetened milk and packaged juices. Looking at a usual day is more useful than judging a single festival sweet. Added sugars also appear in foods that do not taste very sweet.',
        ]),
        section('changes', 'Which changes are easiest to sustain?', [
          'Reduce sweetness step by step or choose fewer sweetened drinks. Keep safe drinking water available at work and while travelling. Plain tea, unsweetened suitable dairy drinks or water may help change the routine. Whole fruit offers a different eating experience from a large glass of juice.',
        ]),
        section('claims', 'What about “natural” sweeteners?', [
          '“Natural” is not a licence for unlimited intake. Honey, syrups and added sweeteners still contribute free sugars. Read the total and added sugar information where provided, and compare the amount you actually drink. Diabetes care needs an individual meal and medicine plan—not a special sweetener alone.',
        ]),
      ],
      adviceTitle: 'When to get tailored advice',
      warning:
        'Persistent thirst, frequent urination or unexplained weight loss should prompt a medical assessment rather than simply switching sweeteners. Do not give honey to babies under one year.',
      faqs: [
        {
          question: 'Is jaggery a diabetes-safe replacement for sugar?',
          answer:
            'It still contributes sugar. People with diabetes should discuss amounts within their individual eating plan rather than assuming it is unrestricted.',
        },
        {
          question: 'Must I never eat sweets again?',
          answer:
            'A sustainable approach considers portions and frequency within the whole diet. A dietitian can help adapt familiar foods to your health needs.',
        },
      ],
      related: [
        'diabetes-early-signs-testing-daily-care',
        'packaged-food-labels-ultra-processed-snacks',
        'balanced-indian-plate-everyday-meals',
      ],
      sources: [
        ref(
          'NHS — Sugar: the facts',
          'https://www.nhs.uk/live-well/eat-well/food-types/how-does-sugar-in-our-diet-affect-our-health/',
        ),
        ref(
          'NHS — Cutting down on sugar',
          'https://www.nhs.uk/live-well/eat-well/how-to-eat-a-balanced-diet/how-to-cut-down-on-sugar-in-your-diet/',
        ),
      ],
    },
  ),
  guide(
    'salt-namkeen-pickles-blood-pressure',
    'Salt beyond the salt shaker: namkeen, pickles and everyday meals',
    'Salt, namkeen and pickles: everyday heart health',
    'Find hidden salt in familiar foods and make practical changes without making meals flavourless.',
    'Food & nutrition',
    'salt-snacks',
    'Namkeen and pickle alongside plain roasted chickpeas',
    {
      season: 'Year-round',
      tags: ['salt', 'sodium', 'namkeen', 'pickle', 'papad', 'blood pressure', 'नमक', 'अचार'],
      answer:
        'Salt intake includes what is already in food as well as what you add while cooking or eating. Frequent salty snacks, pickles, papad and sauces can add up. Smaller portions and lower-salt choices can support blood-pressure care.',
      sections: [
        section('sources', 'Where does daily sodium come from?', [
          'Consider all the salty accompaniments to a meal, not just the main dish. Namkeen, instant foods, sauces and restaurant meals can contribute sodium. Compare labels on similar foods and account for the whole packet if that is what you usually eat.',
        ]),
        section('flavour', 'Keep flavour while changing the habit', [
          'Try herbs, spices, garlic or lemon where suitable, and taste food before adding more salt. Take a smaller pickle portion and choose a less salty snack on most days. Changes work best when the household cook and the people eating the food agree on a gradual approach.',
        ]),
        section('limits', 'What about pink, rock or black salt?', [
          'These salts still contain sodium. Their colour or traditional name does not make them unlimited substitutes. WHO recommends adults keep salt below 5 grams a day from all sources; an individual clinician may advise a different plan for a specific condition.',
        ]),
      ],
      adviceTitle: 'When to discuss salt changes with your clinician',
      warning:
        'Do not replace prescribed blood-pressure medicine with diet changes. Ask before using potassium-based salt substitutes if you have kidney disease or take medicines that affect potassium.',
      faqs: [
        {
          question: 'Does cutting table salt remove all sodium?',
          answer:
            'No. Food already contains sodium, including many packaged and restaurant foods. The total pattern matters.',
        },
        {
          question: 'Is a normal BP reading a reason to stop tablets?',
          answer:
            'No. Continue the prescribed plan and discuss changes with your clinician, even while improving your diet.',
        },
      ],
      related: [
        'high-blood-pressure-checks-daily-care',
        'packaged-food-labels-ultra-processed-snacks',
        'balanced-indian-plate-everyday-meals',
      ],
      sources: [
        ref('WHO — Sodium reduction', 'https://www.who.int/news-room/fact-sheets/detail/sodium-reduction'),
        ref('NHS — Salt in your diet', 'https://www.nhs.uk/live-well/eat-well/food-types/salt-in-your-diet/'),
      ],
    },
  ),
  guide(
    'vegetarian-protein-indian-foods',
    'Vegetarian protein: building variety with familiar Indian foods',
    'Vegetarian protein: dal, beans and Indian meals',
    'Use pulses, beans, suitable dairy, soy and other everyday foods without assuming every person needs a protein powder.',
    'Food & nutrition',
    'vegetarian-protein',
    'Lentils, beans, tofu, curd and peanuts in separate bowls',
    {
      season: 'Year-round',
      tags: ['protein', 'vegetarian', 'dal', 'chana', 'rajma', 'soy', 'sattu', 'प्रोटीन'],
      answer:
        'A varied vegetarian diet can include useful protein sources such as dal, beans, chickpeas, soy and suitable dairy. Include a source regularly rather than relying on grains alone. Protein needs vary, and powders are not automatically necessary for everyone.',
      sections: [
        section('choices', 'Which foods can contribute protein?', [
          'Dal, rajma, chana, peas, tofu and other soy foods are practical options. Milk, plain curd or paneer may suit people who eat dairy; eggs can be another option where acceptable. Nuts and seeds contribute nutrients but do not need to become the main meal.',
        ]),
        section('routine', 'How can meals be made more varied?', [
          'Pair your usual grain with a pulse or another protein food, and rotate choices through the week. For example, a roti-and-vegetable meal could include dal or suitable curd. Preparation, appetite, budget and tolerance matter as much as an idealised menu.',
        ]),
        section('planning', 'What else needs attention in a plant-based diet?', [
          'A fully vegan diet needs planning for nutrients such as vitamin B12, calcium and iron, using appropriate fortified foods or supplements when advised. Very restricted diets can miss important nutrients even when protein intake looks adequate. A clinician or dietitian can assess the whole picture.',
        ]),
      ],
      adviceTitle: 'When to seek an individual protein plan',
      warning:
        'Kidney disease, frailty, pregnancy, poor growth or significant weight loss require personalised advice. Do not start high-protein supplements simply because of an online target.',
      faqs: [
        {
          question: 'Is sattu enough to replace a balanced diet?',
          answer:
            'It can be one useful food, but no single ingredient replaces dietary variety. Check added sugar or salt in prepared drinks.',
        },
        {
          question: 'Does every vegetarian need protein powder?',
          answer:
            'No. Needs depend on diet, health and activity. Assess regular food intake before considering supplements.',
        },
      ],
      related: [
        'balanced-indian-plate-everyday-meals',
        'iron-deficiency-anaemia-food-testing',
        'diabetes-early-signs-testing-daily-care',
      ],
      sources: [
        indiaDiet,
        ref(
          'NHS — Planning a vegan diet',
          'https://www.nhs.uk/live-well/eat-well/how-to-eat-a-balanced-diet/the-vegan-diet/',
        ),
      ],
    },
  ),
  guide(
    'iron-deficiency-anaemia-food-testing',
    'Tired all the time? Iron-rich foods, anaemia and when to get tested',
    'Anaemia: symptoms, iron-rich foods and testing',
    'Food can support nutrition, but persistent tiredness deserves assessment and anaemia treatment depends on its cause.',
    'Food & nutrition',
    'iron-rich-foods',
    'Lentils, chickpeas, leafy vegetables and cut guava',
    {
      season: 'Year-round',
      tags: ['anaemia', 'iron', 'fatigue', 'heavy periods', 'haemoglobin', 'खून की कमी'],
      answer:
        'Tiredness, breathlessness or palpitations can occur with anaemia, but they have other possible causes. A blood test and clinical assessment are needed. Iron-rich foods can help nutrition; they do not replace investigating blood loss or treating a confirmed deficiency.',
      sections: [
        section('assessment', 'Why should tiredness not be self-diagnosed?', [
          'A clinician may ask about periods, pregnancy, bleeding, diet, medicines and other symptoms. Anaemia is not always caused by low iron. The cause determines whether iron, another treatment or further investigation is appropriate.',
        ]),
        section('food', 'Which everyday foods may help?', [
          'Pulses, beans and dark green leafy vegetables can contribute iron; suitable animal foods are another source for people who eat them. Vitamin-C-containing foods, such as guava or citrus, can help the absorption of iron from plant foods. Avoid relying on one “blood-building” drink.',
        ]),
        section('treatment', 'What if iron tablets are prescribed?', [
          'Take them as directed and ask about side effects or the timing of tea, coffee and other medicines. Follow-up testing may be needed. Do not stop early because energy improves, or start someone else’s tablets without knowing why your symptoms are occurring.',
        ]),
      ],
      warning:
        'Seek urgent help for fainting, chest pain, severe breathlessness or substantial bleeding. Persistent fatigue, heavy periods or unexplained weight loss warrants a medical appointment.',
      faqs: [
        {
          question: 'Can beetroot or jaggery alone cure anaemia?',
          answer:
            'No single food reliably treats every cause. Assessment and the correct treatment are important; a varied diet supports that plan.',
        },
        {
          question: 'Is iron suitable for all tired people?',
          answer:
            'No. Tiredness has many causes and excess iron can be harmful. A clinician can decide what testing or supplementation is appropriate.',
        },
      ],
      related: [
        'vegetarian-protein-indian-foods',
        'balanced-indian-plate-everyday-meals',
        'daily-movement-desk-work-habits',
      ],
      sources: [
        ref('WHO — Anaemia', 'https://www.who.int/news-room/fact-sheets/detail/anaemia'),
        ref('NHS — Iron deficiency anaemia', 'https://www.nhs.uk/conditions/iron-deficiency-anaemia/'),
      ],
    },
  ),
  guide(
    'monsoon-food-water-safety',
    'Monsoon food and water safety: safer meals at home and outside',
    'Monsoon food and water safety in India',
    'Reduce avoidable food-safety risks with clean handling, safe water, thorough cooking and appropriate storage.',
    'Seasonal health',
    'monsoon-food-safety',
    'A clean kitchen with covered food and rain outside the window',
    {
      season: 'Monsoon',
      tags: ['monsoon', 'food poisoning', 'street food', 'water safety', 'leftovers', 'बरसात'],
      answer:
        'During rainy weather, focus on the same food-safety basics that matter all year: clean hands and utensils, safe water, separation of raw and cooked food, thorough cooking and safe storage. Appearance or a strong spice flavour cannot prove food is safe.',
      sections: [
        section('home', 'What matters most in the home kitchen?', [
          'Wash hands before handling food and after using the toilet. Keep raw ingredients separate from ready-to-eat food and use clean utensils. Protect stored food and water from contamination. A power interruption can affect refrigeration, so avoid assuming previously chilled food stayed safe.',
        ]),
        section('outside', 'How can you make more informed choices outside?', [
          'Choose food that is freshly cooked and served hot from a place with visibly clean handling. Consider the water used for drinks, ice and washed ingredients. If safe water or hygiene is uncertain, choose another option rather than relying on the food’s smell or popularity.',
        ]),
        section('illness', 'What if vomiting or diarrhoea develops?', [
          'Prevent dehydration and seek age-appropriate advice. Correctly prepared packaged ORS can help replace losses, but severe symptoms require assessment. Do not automatically take antibiotics or an anti-diarrhoeal medicine, particularly for a child. Read the separate diarrhoea guide for warning signs.',
        ]),
      ],
      warning:
        'Blood in stool, severe abdominal pain, repeated vomiting, little urine or unusual drowsiness needs prompt care. Babies and frail older adults can become dehydrated quickly.',
      faqs: [
        {
          question: 'Does adding lemon make unsafe water safe?',
          answer:
            'Do not rely on lemon, flavouring or chilling to make contaminated water safe. Use a reliable safe-water source or an appropriate treatment method.',
        },
        {
          question: 'Can I identify every unsafe meal by smell?',
          answer:
            'No. Food may contain harmful organisms without an obvious change in smell or appearance. Handling and storage are important.',
        },
      ],
      related: [
        'diarrhoea-ors-dehydration-care',
        'dengue-symptoms-warning-signs-prevention',
        'heat-exhaustion-heatstroke-first-aid',
      ],
      sources: [
        ref(
          'WHO — Five keys to safer food',
          'https://www.who.int/activities/promoting-safe-food-handling/five-key-to-safer-food',
        ),
        ref('WHO — Food safety', 'https://www.who.int/news-room/fact-sheets/detail/food-safety'),
      ],
    },
  ),
  guide(
    'winter-air-pollution-asthma-precautions',
    'Winter air pollution: practical precautions for breathing problems',
    'Winter air pollution and asthma precautions',
    'Use local air-quality information, reduce avoidable exposure and keep an asthma action plan ready.',
    'Seasonal health',
    'winter-air-quality',
    'A hazy residential street seen through a closed window with a mask indoors',
    {
      season: 'Winter',
      tags: ['air pollution', 'AQI', 'asthma', 'smog', 'winter', 'Sasaram', 'प्रदूषण', 'दमा'],
      answer:
        'Poor air quality can irritate the airways and worsen existing heart or lung disease. Check a current nearby AQI source, adapt outdoor exertion to conditions and follow your prescribed treatment plan. Persistent or worsening breathing symptoms need assessment.',
      sections: [
        section('aqi', 'How should you use local AQI information?', [
          'Look at the monitoring location and the time of the reading; a distant city’s number may not represent your neighbourhood. For Sasaram or elsewhere in Rohtas, use the nearest available official monitoring information and local advisories. This article does not report a live local AQI or an outbreak.',
        ]),
        section('exposure', 'Which practical steps may reduce exposure?', [
          'Avoid strenuous activity near traffic, smoke or construction dust during poor conditions. Reduce indoor smoke from tobacco, incense or burning fuels where possible. If outdoor exposure is unavoidable, ask about a properly fitting protective mask suitable for your situation; fit matters and protection is not complete.',
        ]),
        section('asthma', 'What if you already have asthma?', [
          'Continue prescribed controller treatment and keep the reliever available as directed. Review inhaler technique and obtain a written action plan. Weather changes and pollution can be triggers; do not replace inhalers with steam, herbal products or an “immunity” supplement.',
        ]),
      ],
      warning:
        'Severe breathlessness, difficulty speaking, blue/grey lips or symptoms not improving with your prescribed rescue plan needs emergency help. Do not wait for the AQI number to change.',
      faqs: [
        {
          question: 'Does a normal-looking sky mean the air is safe?',
          answer: 'Not necessarily. Use current local air-quality information rather than visibility alone.',
        },
        {
          question: 'Should I stop asthma medicine when I feel well?',
          answer:
            'Do not stop prescribed treatment on your own. A clinician can explain when and how it should be adjusted.',
        },
      ],
      related: [
        'cold-flu-symptoms-home-care',
        'allergy-sneezing-runny-nose-care',
        'cold-weather-older-adults-safety',
      ],
      sources: [
        ref('NCDC/MoHFW — Air pollution health advisory', 'https://ncdc.mohfw.gov.in/uploads/pdf/air4.pdf'),
        ref('WHO — Asthma', 'https://www.who.int/news-room/fact-sheets/detail/asthma'),
        ref(
          'WHO — Outdoor air pollution',
          'https://www.who.int/news-room/fact-sheets/detail/ambient-(outdoor)-air-quality-and-health',
        ),
      ],
    },
  ),
  guide(
    'cold-weather-older-adults-safety',
    'Cold-weather care for older adults and people with long-term illness',
    'Cold-weather safety for older adults',
    'Plan warmth, medicines, safer heating and regular check-ins when temperatures fall.',
    'Seasonal health',
    'cold-weather-care',
    'An older adult in warm layers being offered a blanket at home',
    {
      season: 'Winter',
      tags: ['cold wave', 'winter', 'older adults', 'heart disease', 'heating', 'सर्दी', 'बुजुर्ग'],
      answer:
        'Cold conditions can be harder on older adults and people with heart or lung conditions. Warm layers, an appropriate warm indoor space, safe heating and continued medicines can help. Check regularly on people who live alone or have limited mobility.',
      sections: [
        section('prepare', 'What can a family prepare in advance?', [
          'Keep warm clothing and bedding accessible, check medicine supplies and agree how a person living alone will receive help. Meals and drinks should remain available even if travel becomes difficult. Use local weather advisories rather than assuming one temperature threshold suits every home.',
        ]),
        section('heating', 'What makes indoor heating safer?', [
          'Use heating equipment according to its instructions and maintain ventilation appropriate to the appliance. Never use a charcoal brazier, outdoor barbecue or generator in an enclosed living space: carbon monoxide can build up. A warm room is not safe if the heat source creates dangerous fumes.',
        ]),
        section('routine', 'How can normal care continue?', [
          'Follow the existing heart, lung or diabetes plan and ask about suitable winter vaccination where relevant. Keep moving gently indoors if able. Discuss new breathlessness, reduced activity or worsening swelling with a clinician instead of attributing every change to the weather.',
        ]),
      ],
      warning:
        'New confusion, marked drowsiness, chest pain or difficulty breathing requires urgent assessment. If carbon monoxide exposure is suspected, leave for fresh air if safe and get emergency help.',
      faqs: [
        {
          question: 'Is alcohol a good way to keep warm?',
          answer:
            'Do not use alcohol as a cold-protection strategy. Warm clothing, safe shelter and appropriate heating are more reliable.',
        },
        {
          question: 'Can every winter illness be managed at home?',
          answer:
            'No. Older adults and people with chronic illness may need earlier assessment, especially with changes in breathing, alertness or daily function.',
        },
      ],
      related: [
        'winter-air-pollution-asthma-precautions',
        'high-blood-pressure-checks-daily-care',
        'cold-flu-symptoms-home-care',
      ],
      sources: [
        ref(
          'UKHSA — Keeping warm and well',
          'https://www.gov.uk/government/publications/keeping-warm-and-well-staying-safe-in-cold-weather/top-tips-for-keeping-warm-and-well-this-winter',
        ),
        ref('NHS — Carbon monoxide poisoning', 'https://www.nhs.uk/conditions/carbon-monoxide-poisoning/'),
      ],
    },
  ),
  guide(
    'constipation-fibre-water-food-habits',
    'Constipation: fibre, fluids and everyday food habits that may help',
    'Constipation: fibre, fluids and daily habits',
    'Make gradual changes to food and routine, and recognise when constipation needs more than a home remedy.',
    'Everyday wellbeing',
    'constipation-fibre',
    'Whole grains, vegetables, papaya and drinking water on a kitchen counter',
    {
      season: 'Year-round',
      tags: ['constipation', 'fibre', 'water', 'bowel habits', 'कब्ज'],
      answer:
        'For many adults, gradually increasing fibre, drinking appropriately and keeping active can help constipation. Regular toilet time also matters. Persistent symptoms, bleeding or unexplained weight loss should be assessed rather than repeatedly treated with home remedies.',
      sections: [
        section('recognise', 'What counts as a change in bowel habits?', [
          'Hard stools, straining or going less often than usual may indicate constipation. Your normal pattern matters; a daily bowel movement is not the only definition of healthy digestion. Note how long the change has lasted and any new medicines.',
        ]),
        section('food', 'How can meals change gradually?', [
          'Add suitable vegetables, fruit, pulses and whole grains over time rather than making a sudden large jump in fibre. Papaya, oats or whole-wheat roti may be practical foods, but none is a guaranteed cure. Drink regularly unless a clinician has restricted fluids.',
        ]),
        section('routine', 'What else can help?', [
          'Use the toilet when the urge comes and make time without rushing. A short walk or other appropriate movement may support the routine. Ask a pharmacist or clinician about a suitable short-term treatment if simple measures fail; do not stop a prescribed medicine without advice.',
        ]),
      ],
      warning:
        'Severe abdominal pain with vomiting, inability to pass gas or significant bleeding needs urgent care. Persistent constipation, weight loss or a new unexplained bowel change warrants medical review.',
      faqs: [
        {
          question: 'Should I take a laxative every day on my own?',
          answer:
            'Not without advice about the cause and suitable treatment. Some people need longer-term care, but the plan should be reviewed.',
        },
        {
          question: 'Can everyone simply drink more water?',
          answer:
            'Fluid advice changes in conditions such as heart or kidney disease. Follow your individual instructions if you have a restriction.',
        },
      ],
      related: [
        'balanced-indian-plate-everyday-meals',
        'daily-movement-desk-work-habits',
        'acidity-reflux-meal-timing',
      ],
      sources: [
        ref('NHS — Constipation', 'https://www.nhs.uk/conditions/constipation/'),
        ref(
          'NIDDK — Treatment for constipation',
          'https://www.niddk.nih.gov/health-information/digestive-diseases/constipation/treatment',
        ),
      ],
    },
  ),
  guide(
    'acidity-reflux-meal-timing',
    'Acidity after meals: portion size, food triggers and bedtime habits',
    'Acidity and reflux: meals, triggers and timing',
    'Understand recurring heartburn and why persistent symptoms or chest pain should not be dismissed as “just gas”.',
    'Everyday wellbeing',
    'acidity-meal-habits',
    'A modest simple evening meal served before nightfall',
    {
      season: 'Year-round',
      tags: ['acidity', 'reflux', 'heartburn', 'GERD', 'meal timing', 'एसिडिटी'],
      answer:
        'Acid reflux can cause a burning chest sensation or sour taste, often after eating or lying down. Smaller meals, identifying personal triggers and avoiding meals close to bedtime may help. New or concerning chest pain must not be self-diagnosed as acidity.',
      sections: [
        section('patterns', 'What should you notice about the pattern?', [
          'Record when discomfort happens, meal size, bedtime and any medicines. Coffee, alcohol, fatty foods or spicy dishes can trigger symptoms in some people, but the same list does not apply to everyone. Restricting many foods unnecessarily can make a diet difficult to sustain.',
        ]),
        section('timing', 'What changes are worth discussing?', [
          'Try smaller meals and avoid eating in the three to four hours before bed. Notice whether late, heavy dinners worsen symptoms. Do not immediately lie down after a large meal. Ask about weight management or smoking support where relevant, without blaming symptoms on willpower.',
        ]),
        section('review', 'When is a consultation useful?', [
          'Frequent symptoms, repeated reliance on antacids or symptoms that do not improve deserve review. A pharmacist can advise on short-term relief, but ongoing treatment should address the cause. Do not stop prescribed medicines because you think one may be contributing.',
        ]),
      ],
      warning:
        'Seek emergency help for new chest pressure or pain with breathlessness, sweating or pain spreading to the arm or jaw. Difficulty swallowing, vomiting blood, black stools or unexplained weight loss also needs prompt medical attention.',
      faqs: [
        {
          question: 'Does spicy food cause every case of acidity?',
          answer:
            'No. Triggers and underlying causes differ. A short symptom record is more useful than assuming all spices must be removed.',
        },
        {
          question: 'Is chest pain always reflux if it follows a meal?',
          answer:
            'No. Heart and other serious conditions can also cause chest discomfort. Act on concerning symptoms rather than relying on timing alone.',
        },
      ],
      related: [
        'balanced-indian-plate-everyday-meals',
        'packaged-food-labels-ultra-processed-snacks',
        'high-blood-pressure-checks-daily-care',
      ],
      sources: [
        ref('NHS — Heartburn and acid reflux', 'https://www.nhs.uk/conditions/heartburn-and-acid-reflux/'),
        ref(
          'NIDDK — GERD symptoms and causes',
          'https://www.niddk.nih.gov/health-information/digestive-diseases/acid-reflux-ger-gerd-adults/symptoms-causes',
        ),
      ],
    },
  ),
  guide(
    'daily-movement-desk-work-habits',
    'Long hours sitting? Build more movement into a normal working day',
    'Daily movement and desk-work habits',
    'Start with manageable activity, break up sitting and adapt outdoor exercise to heat, air quality and your health.',
    'Everyday wellbeing',
    'daily-movement',
    'An office worker taking a standing stretch break beside a desk',
    {
      season: 'Year-round',
      tags: ['exercise', 'walking', 'sedentary', 'desk work', 'physical activity', 'व्यायाम'],
      answer:
        'Some activity is better than none. Break up long sitting periods and gradually add movement suited to your fitness and health. For most adults, public-health guidance recommends at least 150 minutes of moderate activity a week, plus strengthening work.',
      sections: [
        section('start', 'What is a realistic starting point?', [
          'Try a short walk, standing breaks or an appropriate seated movement routine. Spread activity through the week rather than trying to compensate with one exhausting session. A suitable routine may look different for a disabled person, a new parent or someone recovering from illness.',
        ]),
        section('build', 'How can movement fit everyday life?', [
          'Link a brief break to a regular task: a phone call, finishing a work block or a household chore. Build duration gradually and include suitable muscle-strengthening activity. A gym membership or expensive wearable is not essential to begin.',
        ]),
        section('weather', 'How should Indian weather change the plan?', [
          'During severe heat, choose a cooler time or an indoor option. When local air quality is poor, avoid hard outdoor exertion near traffic or smoke. If you have asthma, heart disease or have not exercised for a long time, ask what intensity is appropriate before increasing effort.',
        ]),
      ],
      warning:
        'Stop and seek urgent help for chest pain, fainting or severe breathlessness during activity. Persistent pain, recent illness or a chronic condition may require an individual activity plan.',
      faqs: [
        {
          question: 'Do I need 10,000 steps every day?',
          answer:
            'There is no single step count that suits everyone. Time, intensity, strengthening and reducing prolonged sitting all matter.',
        },
        {
          question: 'Are short activity breaks worthwhile?',
          answer:
            'Yes. They can help reduce sedentary time and make a regular routine more achievable. Build gradually according to your ability.',
        },
      ],
      related: [
        'heat-exhaustion-heatstroke-first-aid',
        'winter-air-pollution-asthma-precautions',
        'high-blood-pressure-checks-daily-care',
      ],
      sources: [
        ref('WHO — Physical activity', 'https://www.who.int/news-room/fact-sheets/detail/physical-activity'),
        ref(
          'NHS — Physical activity guidelines for adults',
          'https://www.nhs.uk/live-well/exercise/physical-activity-guidelines-for-adults-aged-19-to-64/',
        ),
      ],
    },
  ),
];
