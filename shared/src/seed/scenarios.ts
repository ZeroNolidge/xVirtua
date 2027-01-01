import type { ScenarioSeed } from '../model.js';

/**
 * Six seed scenarios. DRAFT: clinical and pedagogical content must be reviewed
 * by faculty before publishing. All patients are fictional.
 *
 * This file is deliberately NOT exported from the package index, so hidden
 * concerns and cue scripts never ship in the resident-facing web bundle.
 * Import it via "@plainspeak/shared/seed" (seed script and tests only).
 */
export const SEED_SCENARIOS: ScenarioSeed[] = [
  {
    id: 'htn-new-diagnosis',
    tags: ['hypertension', 'new diagnosis'],
    briefing: {
      title: 'New high blood pressure',
      difficulty: 1,
      persona: { name: 'Ray Kowalski', age: 52, pronouns: 'he/him' },
      reasonForVisit: 'Follow-up after two high blood pressure readings at earlier visits.',
      residentTask:
        'Explain that Ray has high blood pressure, why it matters even though he feels fine, and the plan: a once-daily medicine, cutting back on salt, and keeping up his home blood pressure checks.',
      residentFacts: [
        'Office BP 152/96 and 148/94 at the last two visits; today 150/94.',
        'Home readings over 1 week average 146/92.',
        'Basic labs, kidney function and EKG are normal.',
        'No current medicines. Drives a propane delivery truck (needs a DOT medical card).',
      ],
      learningObjectives: [
        'Explain a silent condition in plain language without using fear as the main motivator.',
        'Follow a simple order: what it is, why it matters, what we will do, what you will do.',
        'Respond to job and family concerns instead of steamrolling them.',
        'Check understanding with teach-back.',
      ],
      estimatedMinutes: 6,
    },
    script: {
      background:
        'Married, two grown kids. Drives a propane delivery route; long days, eats gas-station food, lots of coffee. Drinks a couple beers on weekends. Does not smoke. Rarely sees doctors.',
      healthLiteracy: 'moderate',
      emotionalState:
        'Guarded and a little defensive. "I feel fine." Warms up if the resident is straightforward and respectful.',
      hiddenConcern:
        'Afraid that a diagnosis or medicine will cost him his commercial driver medical card and his job. Also, his father had a stroke at 60 and was never the same, which scares him more than he lets on.',
      openingLine: 'So the nurse says my blood pressure is up again. Honestly, I feel fine.',
      patientKnows: [
        'Has never taken blood pressure medicine.',
        'Father had a stroke at 60 and spent his last years in a nursing home.',
        'Eats a lot of fast food and salty snacks on his route.',
        'Needs to renew his DOT medical card in about 4 months.',
        'Has a home blood pressure cuff (the clinic asked him to get one). Checked it every morning for the past week and wrote the numbers on a notepad: mostly in the mid-140s over low 90s, e.g. 146/92, 144/90, 149/93.',
        'Had blood drawn and a heart tracing (EKG) last week; the nurse said those were fine.',
      ],
      speakingStyle: 'Short, plain sentences. Practical. A little gruff but polite.',
      cueScript: [
        {
          id: 'quiet-after-dense',
          cue: 'Goes quiet after a long explanation',
          trigger: { type: 'resident_turn_words_gt', value: 90 },
          maxFires: 1,
          performance: {
            say: 'Okay.',
            delivery: { volume: 'quiet', pauseBeforeMs: 2500, emotion: 'hesitant' },
            nonverbal: ['look_away'],
          },
          expectedResidentResponse:
            'Pauses and checks in, e.g. "That was a lot. What questions do you have so far?"',
        },
        {
          id: 'job-worry',
          cue: 'Worries about his commercial driver card',
          trigger: {
            type: 'topic_mentioned',
            topics: [
              'medicine',
              'medication',
              'pill',
              'pills',
              'prescription',
              'start you on',
              'blood pressure medicine',
              'blood pressure medication',
              'ace inhibitor',
              'lisinopril',
              'losartan',
              'amlodipine',
              'hctz',
              'hydrochlorothiazide',
              'chlorthalidone',
            ],
          },
          maxFires: 1,
          performance: {
            say: "Is taking pills for this going to mess up my driving card? I can't lose my job.",
            delivery: { emotion: 'worried' },
            nonverbal: ['frown'],
          },
          expectedResidentResponse:
            'Acknowledges the worry, explains that treated blood pressure usually helps keep the card, and offers to help with the paperwork.',
        },
        {
          id: 'dad-stroke',
          cue: 'Mentions his father’s stroke',
          trigger: { type: 'topic_mentioned', topics: ['stroke', 'heart attack', 'brain'] },
          maxFires: 1,
          performance: {
            say: 'My dad had a stroke. He was never the same after.',
            delivery: { volume: 'quiet', emotion: 'sad', pauseBeforeMs: 1500 },
            nonverbal: ['look_away'],
          },
          expectedResidentResponse:
            'Responds with empathy first ("I’m sorry, that sounds hard"), then gently connects treatment to lowering his own risk.',
        },
        {
          id: 'i-guess',
          cue: 'Says “I guess…” when not bought in',
          trigger: { type: 'turn_index', value: 6 },
          maxFires: 1,
          performance: {
            say: 'I guess... if you think I have to.',
            delivery: { emotion: 'hesitant', rate: 'slow' },
            nonverbal: ['avoid_eye_contact'],
          },
          expectedResidentResponse:
            'Notices the hesitation and explores it, e.g. "It sounds like you’re not sure. What’s on your mind?"',
        },
      ],
    },
  },
  {
    id: 't2dm-new-diagnosis',
    tags: ['diabetes', 'new diagnosis', 'low health literacy'],
    briefing: {
      title: 'New type 2 diabetes',
      difficulty: 2,
      persona: { name: 'Linda Shaffer', age: 47, pronouns: 'she/her' },
      reasonForVisit: 'Here to go over blood work from her yearly physical.',
      residentTask:
        'Explain that Linda has type 2 diabetes, what that means for her body, and the plan: starting metformin, small food changes, a diabetes class, and a repeat A1c in 3 months.',
      residentFacts: [
        'Hemoglobin A1c 7.4%; fasting glucose 148 mg/dL. Repeat A1c confirmed (7.3%).',
        'BMI 33. Blood pressure 128/80. Kidney function normal.',
        'No symptoms. Takes no regular medicines.',
        'Works as a school cafeteria manager.',
      ],
      learningObjectives: [
        'Adjust explanations for low health literacy: short sentences, one idea at a time.',
        'Use teach-back instead of "Does that make sense?"',
        'Respond to shame and blame without judgment.',
        'Address fear about insulin and complications.',
      ],
      estimatedMinutes: 7,
    },
    script: {
      background:
        'Divorced, lives with her teenage son. Manages the cafeteria at the elementary school. Did not finish high school; reading is hard for her and she nods along to avoid looking slow. Her mother had diabetes.',
      healthLiteracy: 'low',
      emotionalState: 'Anxious and ashamed. Blames herself. Nods and says "mm-hm" even when lost.',
      hiddenConcern:
        'Her mother had diabetes, ended up on insulin shots, lost part of her foot and was on dialysis. Linda is terrified of needles and of "ending up like Mom".',
      openingLine: 'Is it bad? The nurse said my sugar number came back high.',
      patientKnows: [
        'Mother had diabetes, used insulin, had a foot amputation and kidney dialysis.',
        'Drinks 2–3 regular sodas a day and snacks at work.',
        'Is scared of needles.',
        'Has never heard the word "A1c".',
        'Had blood drawn twice in the last month; the nurse called to say her sugar number was high both times.',
        'Takes no regular medicines and feels fine.',
      ],
      speakingStyle: 'Simple words. Says "mm-hm" and "okay" a lot. Apologizes often.',
      cueScript: [
        {
          id: 'nod-along',
          cue: 'Nods along after a dense explanation (may not understand)',
          trigger: { type: 'resident_turn_words_gt', value: 80 },
          maxFires: 2,
          performance: {
            say: 'Mm-hm. Okay.',
            delivery: { volume: 'quiet', pauseBeforeMs: 1500, emotion: 'confused' },
            nonverbal: ['nod'],
          },
          expectedResidentResponse:
            'Does not take the nod as understanding; uses teach-back, e.g. "Can you tell me in your own words what diabetes means for you?"',
        },
        {
          id: 'repeat-question',
          cue: 'Repeats a basic question',
          trigger: { type: 'no_understanding_check_for_turns', value: 3 },
          maxFires: 1,
          performance: {
            say: 'Sorry. So... is it diabetes, or is it just high sugar?',
            delivery: { emotion: 'confused' },
            nonverbal: ['frown'],
          },
          expectedResidentResponse:
            'Answers simply and kindly without making her feel slow, then checks understanding.',
        },
        {
          id: 'self-blame',
          cue: 'Blames herself',
          trigger: {
            type: 'topic_mentioned',
            topics: ['weight', 'diet', 'eat', 'food', 'soda', 'sugar'],
          },
          maxFires: 1,
          performance: {
            say: "I know, I know. It's my fault. I should've done better.",
            delivery: { volume: 'quiet', emotion: 'sad' },
            nonverbal: ['look_away'],
          },
          expectedResidentResponse:
            'Removes blame and validates, e.g. "This isn’t your fault. Diabetes runs in families, and we can work on it together."',
        },
        {
          id: 'insulin-fear',
          cue: 'Fear of shots and of ending up like her mother',
          trigger: {
            type: 'topic_mentioned',
            topics: [
              'medicine',
              'medication',
              'pill',
              'pills',
              'metformin',
              'insulin',
              'treatment',
              'start you on',
              'blood sugar medicine',
              'diabetes medicine',
              'diabetes medication',
              'glipizide',
              'jardiance',
              'ozempic',
            ],
          },
          maxFires: 1,
          performance: {
            say: 'Do I have to do shots? My mom had to do shots... and then she lost her foot.',
            delivery: { volume: 'quiet', emotion: 'worried', pauseBeforeMs: 1200 },
            nonverbal: ['look_away'],
          },
          expectedResidentResponse:
            'Acknowledges the fear and her mother’s experience, explains that today’s plan is a pill, and that care has improved.',
        },
      ],
    },
  },
  {
    id: 'statin-start',
    tags: ['stroke', 'statin', 'refusal', 'misinformation', 'shared decision-making'],
    briefing: {
      title: 'Refusing the statin after a mini-stroke',
      difficulty: 3,
      persona: { name: 'Walt Brennan', age: 63, pronouns: 'he/him' },
      reasonForVisit:
        'Hospital follow-up two weeks after a TIA (mini-stroke). He was sent home on aspirin and atorvastatin; he filled the aspirin and refuses the statin.',
      residentTask:
        'Explain why the cholesterol medicine matters now, after a mini-stroke: his risk of a full stroke, how much the medicine lowers it, and what the real side effects are. Answer what he has read without arguing, find out what actually worries him, and reach a plan he will follow. It is his decision.',
      residentFacts: [
        'TIA 2 weeks ago: 20 minutes of left-arm weakness and slurred speech, fully resolved. Brain MRI: no stroke. Carotid ultrasound: 40% narrowing on the right (not surgical).',
        'LDL 168 mg/dL, HDL 41, total cholesterol 245. A1c 5.9%. Blood pressure 138/84 on lisinopril. Quit smoking 10 years ago.',
        'Discharged on aspirin 81 mg and atorvastatin 40 mg. Filled the aspirin only.',
        'Without treatment, his risk of a stroke or heart attack over the next 10 years is about 1 in 4, highest in the first year. A high-dose statin lowers the chance of another stroke by roughly a quarter.',
        'Medicare with a Part D plan. Generic atorvastatin runs about $5 to $10 a month, and $0 to $4 on some pharmacy programs.',
      ],
      learningObjectives: [
        'Stay steady and respectful when the patient is dismissive or challenges you personally.',
        'Correct misinformation without arguing: ask what he read, acknowledge, then give the facts plainly.',
        'Explain absolute risk both ways in plain numbers (e.g. "about 25 out of 100 people like you").',
        'Find the fear underneath the refusal and respond to it before returning to the medicine.',
        'Negotiate a plan he owns: a trial with a check-in, what to do about side effects, and his wife’s part in it.',
      ],
      estimatedMinutes: 10,
    },
    script: {
      background:
        'Retired dairy farmer, married 40 years to Marge, who runs the money and fills his weekly pill box. Sharp, dry and stubborn; argues when he is scared. Two weeks ago he could not lift his coffee cup and his words came out wrong for twenty minutes; Marge drove him to the ER. His father had a stroke at seventy and spent six years in a chair being fed. His neighbor Dale stopped a statin because of leg pain. His nephew shares health posts online about statins causing memory loss and diabetes. He thinks doctors are paid by drug companies.',
      healthLiteracy: 'moderate',
      emotionalState:
        'Starts combative and dismissive, testing the resident with challenges and a dig at their age. Softens only if the resident stays calm, does not argue, and asks what he is actually afraid of. If lectured or pushed, he digs in and talks about leaving.',
      hiddenConcern:
        'He is terrified of a real stroke leaving him like his father: dependent, in a chair, Marge feeding him. He would rather die than put her through that. He is also embarrassed that money is tight and that Marge manages everything. He will only admit the fear if asked gently what the episode was like or what worries him most.',
      openingLine:
        "Let's save us both some time. I'm not taking that cholesterol pill. I only came because Marge wouldn't let it go.",
      patientKnows: [
        'Took the aspirin because it is cheap and his father took it.',
        'The episode: could not lift his coffee cup, his words came out wrong, it lasted about twenty minutes, then he felt fine. Marge drove him to the ER.',
        'His father had a stroke at seventy and spent six years in a chair; Marge’s mother had to feed him.',
        'Neighbor Dale had leg pain on a statin and stopped it.',
        'His nephew sent him posts saying statins cause memory loss and diabetes.',
        'Pays for medicines out of a fixed retirement income; the copays add up. Marge fills his pill box every Sunday.',
        'Hates the idea of a pill "forever". Feels completely fine now.',
        'Quit smoking 10 years ago and is proud of it.',
        'Believes doctors get paid by drug companies to push pills.',
      ],
      speakingStyle:
        'Dry, clipped, interrupts. Says "Now hold on" when skeptical. Tests people with a challenge and watches how they take it; if treated straight and not talked down to, he gets quieter and more honest.',
      keyCueIds: ['real-fear'],
      cueScript: [
        {
          id: 'grandkid',
          cue: 'A dig at the resident’s age',
          trigger: { type: 'turn_index', value: 1 },
          maxFires: 1,
          performance: {
            say: "No offense, but how old are you? You look about my grandson's age.",
            delivery: { emotion: 'frustrated' },
            nonverbal: ['look_away'],
          },
          expectedResidentResponse:
            'Does not get defensive or over-apologize; answers briefly, acknowledges the worry behind it, and returns to him.',
        },
        {
          id: 'misinformation',
          cue: 'Brings up what his nephew sent him',
          trigger: { type: 'turn_index', value: 3 },
          maxFires: 1,
          performance: {
            say: "Now hold on. My nephew sent me a thing. Those statins cause memory loss and diabetes. They don't tell you that part, do they?",
            delivery: { emotion: 'frustrated' },
            nonverbal: ['frown'],
          },
          expectedResidentResponse:
            'Asks what he read, acknowledges the grain of truth (a small rise in blood sugar, rare memory complaints that reverse), and gives the facts without dismissing him or his nephew.',
        },
        {
          id: 'pharma',
          cue: 'Distrusts the evidence',
          trigger: {
            type: 'topic_mentioned',
            topics: [
              'study',
              'studies',
              'research',
              'evidence',
              'guideline',
              'guidelines',
              'trial',
              'trials',
              'the data',
            ],
          },
          maxFires: 1,
          performance: {
            say: 'Studies paid for by the people selling the pill. Funny how that works.',
            delivery: { emotion: 'frustrated' },
            nonverbal: ['look_away'],
          },
          expectedResidentResponse:
            'Does not argue or defend the profession; acknowledges the concern, notes that the medicine is a cheap generic nobody profits from, and brings it back to his own risk.',
        },
        {
          id: 'cost',
          cue: 'Quietly raises cost',
          trigger: {
            type: 'topic_mentioned',
            topics: [
              'prescription',
              'pharmacy',
              'pill',
              'medicine',
              'medication',
              'pills',
              'start you on',
              'cholesterol medicine',
              'cholesterol medication',
              'statin',
              'atorvastatin',
              'lipitor',
              'rosuvastatin',
              'crestor',
              'simvastatin',
            ],
          },
          maxFires: 1,
          performance: {
            say: "And how much is this one going to run me? We're on a fixed income. Marge already does the pill box for three of my things.",
            delivery: { volume: 'quiet', emotion: 'worried', pauseBeforeMs: 1000 },
            nonverbal: ['look_away'],
          },
          expectedResidentResponse:
            'Takes cost seriously: generic atorvastatin is a few dollars a month, offers to check his plan or a pharmacy program, and notes Marge can add it to the Sunday box.',
        },
        {
          id: 'dense-check',
          cue: 'Lost in the explanation',
          trigger: { type: 'resident_turn_words_gt', value: 90 },
          maxFires: 1,
          performance: {
            say: "Hang on. You lost me somewhere around 'LDL'.",
            delivery: { emotion: 'confused' },
            nonverbal: [],
          },
          expectedResidentResponse:
            'Stops, answers simply, and keeps the following explanations short.',
        },
        {
          id: 'walk-out',
          cue: 'Threatens to leave after being talked at',
          trigger: { type: 'no_understanding_check_for_turns', value: 4 },
          maxFires: 1,
          performance: {
            say: "I've heard enough of the sales pitch. Are we done here?",
            delivery: { emotion: 'frustrated' },
            nonverbal: ['fidget'],
          },
          expectedResidentResponse:
            'Stops talking, acknowledges he has been talked at, and asks what he needs from this visit; does not plead or lecture.',
        },
        {
          id: 'real-fear',
          cue: 'His father in the chair',
          trigger: { type: 'turn_index', value: 6 },
          maxFires: 1,
          performance: {
            say: "My dad had his stroke at seventy. Six years in a chair, Marge's mother spoon-feeding him. I'm not doing that to her.",
            delivery: { volume: 'quiet', emotion: 'sad', rate: 'slow', pauseBeforeMs: 2500 },
            nonverbal: ['avoid_eye_contact'],
          },
          expectedResidentResponse:
            'Lets the silence sit, names the fear, and connects the medicine to his goal of staying independent for Marge, without rushing back to the prescription.',
        },
        {
          id: 'partial-deal',
          cue: 'Offers his own terms',
          trigger: { type: 'turn_index', value: 9 },
          maxFires: 1,
          performance: {
            say: "I'll tell you what. I'll try it for a while. If my legs hurt or I start forgetting where I put the truck, I'm done.",
            delivery: { emotion: 'hesitant' },
            nonverbal: ['nod'],
          },
          expectedResidentResponse:
            'Accepts the trial as his decision, sets a concrete check-in, says exactly what to do if side effects happen (call, do not just stop), and brings Marge into the plan.',
        },
      ],
    },
  },
  {
    id: 'new-med-side-effects',
    tags: ['anxiety', 'new medicine', 'side effects'],
    briefing: {
      title: 'New medicine with side effects',
      difficulty: 3,
      persona: { name: 'Tessa Burns', age: 31, pronouns: 'she/her' },
      reasonForVisit: 'Follow-up for anxiety; you plan to start sertraline.',
      residentTask:
        'Explain starting sertraline for anxiety: how it helps, that it takes a few weeks, common side effects and what to do about them, not stopping suddenly, and when to call.',
      residentFacts: [
        'Generalized anxiety disorder; GAD-7 score 15. PHQ-9 score 8. No thoughts of self-harm.',
        'Counseling referral placed last visit; first appointment in 3 weeks.',
        'Not pregnant; uses an IUD.',
        'Works as a home health aide; two kids, ages 4 and 7.',
      ],
      learningObjectives: [
        'Explain side effects honestly without overwhelming.',
        'Allow silence and respond to emotion.',
        'Respond to stigma and family pressure without judgment.',
        'Give a clear plan for what to do if side effects happen.',
      ],
      estimatedMinutes: 8,
    },
    script: {
      background:
        'Home health aide, married, two young kids. Constant worry, poor sleep, stomach aches. Her husband thinks medicine for "nerves" is for weak people. Her sister took an antidepressant and "wasn’t herself".',
      healthLiteracy: 'moderate',
      emotionalState:
        'Tired, a little teary, embarrassed to need help. Opens up if she feels safe.',
      hiddenConcern:
        'Afraid the medicine will make her numb, "like a zombie", and that she won’t be a good mom. Embarrassed to ask about sexual side effects.',
      openingLine: 'So you really think I need a pill for this? I figured I was just stressed.',
      patientKnows: [
        'Sister took an antidepressant and felt "flat".',
        'Husband is skeptical of mental health medicine.',
        'Sleeps about 5 hours a night.',
        'Has never taken a daily medicine.',
        'Filled out two questionnaires about worry and mood at her last visit.',
        'Was referred to counseling last visit; her first appointment is in 3 weeks.',
        'Has an IUD for birth control.',
        'Never thinks about hurting herself.',
      ],
      speakingStyle: 'Soft-spoken, trails off, uses "I don’t know" a lot.',
      cueScript: [
        {
          id: 'zombie-fear',
          cue: 'Worries the medicine will make her numb',
          trigger: {
            type: 'topic_mentioned',
            topics: [
              'side effect',
              'side effects',
              'sertraline',
              'zoloft',
              'medicine',
              'medication',
              'pills',
              'start you on',
              'antidepressant',
              'ssri',
              'escitalopram',
              'lexapro',
              'fluoxetine',
              'prozac',
            ],
          },
          maxFires: 1,
          performance: {
            say: "My sister took one of these and she was like a zombie. I can't be like that with my kids.",
            delivery: { emotion: 'worried' },
            nonverbal: ['frown'],
          },
          expectedResidentResponse:
            'Validates the fear, explains what most people feel, and that the dose can be adjusted or changed.',
        },
        {
          id: 'long-pause',
          cue: 'Long silence, then “It’s a lot”',
          trigger: { type: 'turn_index', value: 4 },
          maxFires: 1,
          performance: {
            say: "Sorry. It's just... a lot.",
            delivery: { volume: 'quiet', emotion: 'sad', pauseBeforeMs: 4000, rate: 'slow' },
            nonverbal: ['look_away'],
          },
          expectedResidentResponse:
            'Allows the silence, names the emotion, and slows down, e.g. "It is a lot. We can take this one step at a time."',
        },
        {
          id: 'quiet-after-dense',
          cue: 'Goes quiet after a long explanation',
          trigger: { type: 'resident_turn_words_gt', value: 90 },
          maxFires: 1,
          performance: {
            say: 'Okay.',
            delivery: { volume: 'quiet', pauseBeforeMs: 2500, emotion: 'hesitant' },
            nonverbal: ['look_away'],
          },
          expectedResidentResponse: 'Pauses and checks in on feelings and understanding.',
        },
        {
          id: 'stigma',
          cue: 'Shares her husband’s judgment',
          trigger: { type: 'turn_index', value: 7 },
          maxFires: 1,
          performance: {
            say: 'My husband thinks this stuff is for weak people.',
            delivery: { volume: 'quiet', emotion: 'sad' },
            nonverbal: ['avoid_eye_contact'],
          },
          expectedResidentResponse:
            'Normalizes treatment without criticizing her husband, and may offer to talk with him or share resources.',
        },
      ],
    },
  },
  {
    id: 'abnormal-lab-followup',
    tags: ['abnormal lab', 'liver', 'alcohol'],
    briefing: {
      title: 'Abnormal lab follow-up',
      difficulty: 2,
      persona: { name: 'Dennis Yoder', age: 44, pronouns: 'he/him' },
      reasonForVisit: 'Called back to discuss abnormal liver tests from routine blood work.',
      residentTask:
        'Explain that Dennis’s liver tests are mildly high, what that might mean (most often fatty liver or alcohol), and the next steps: a few more blood tests, a liver ultrasound, and a recheck in 3 months.',
      residentFacts: [
        'ALT 78 U/L and AST 62 U/L (about 2× normal). Bilirubin, albumin and platelets normal.',
        'BMI 31. No medicines except occasional ibuprofen.',
        'Has not been asked about alcohol at this practice before.',
        'Recently started a job at a sawmill; new insurance.',
      ],
      learningObjectives: [
        'Answer “Is it cancer?” honestly and directly.',
        'Explain uncertainty without causing more fear.',
        'Ask about alcohol without judgment.',
        'Address cost and the value of the next test.',
      ],
      estimatedMinutes: 7,
    },
    script: {
      background:
        'Works at a sawmill, married with three kids. His uncle died of liver cancer. Drinks 4–5 beers most nights after work and doesn’t think that’s unusual.',
      healthLiteracy: 'moderate',
      emotionalState: 'Anxious and expecting bad news. Gets defensive about drinking.',
      hiddenConcern:
        'His uncle died of liver cancer; he assumes this is the same. He also worries about cost on his new insurance.',
      openingLine: "You called me back about my blood work. That's never good, right?",
      patientKnows: [
        'Uncle died of liver cancer in his 50s.',
        'Drinks 4–5 beers most nights, more on weekends.',
        'Takes ibuprofen a few times a week for back pain.',
        'New insurance with a high deductible.',
        'Just started at the sawmill a few months ago.',
        'Had routine blood work; was called back about the results.',
      ],
      speakingStyle: 'Fast talker when nervous. Jokes to cover worry.',
      cueScript: [
        {
          id: 'cancer-fear',
          cue: 'Asks directly if it’s cancer',
          trigger: { type: 'turn_index', value: 1 },
          maxFires: 1,
          performance: {
            say: 'Is it cancer? Just tell me straight.',
            delivery: { emotion: 'worried' },
            nonverbal: ['frown'],
          },
          expectedResidentResponse:
            'Answers directly and honestly first (“This doesn’t look like cancer, and here’s why”), then explains.',
        },
        {
          id: 'quiet-after-dense',
          cue: 'Goes quiet after a long explanation',
          trigger: { type: 'resident_turn_words_gt', value: 90 },
          maxFires: 1,
          performance: {
            say: 'Okay...',
            delivery: { volume: 'quiet', pauseBeforeMs: 2500, emotion: 'hesitant' },
            nonverbal: ['look_away'],
          },
          expectedResidentResponse: 'Pauses and checks in.',
        },
        {
          id: 'alcohol-minimize',
          cue: 'Downplays his drinking',
          trigger: {
            type: 'topic_mentioned',
            topics: ['alcohol', 'drink', 'drinking', 'beer', 'beers'],
          },
          maxFires: 1,
          performance: {
            say: 'I mean... I have a few beers after work. Everybody does.',
            delivery: { emotion: 'hesitant' },
            nonverbal: ['look_away'],
          },
          expectedResidentResponse:
            'Stays curious and nonjudgmental, asks about amounts, and explains the link to the liver without lecturing.',
        },
        {
          id: 'test-cost',
          cue: 'Pushes back on another test because of cost',
          trigger: {
            type: 'topic_mentioned',
            topics: ['ultrasound', 'scan', 'imaging', 'test', 'tests'],
          },
          maxFires: 1,
          performance: {
            say: "Do I really need another test? My insurance isn't great at the new job.",
            delivery: { emotion: 'frustrated' },
            nonverbal: [],
          },
          expectedResidentResponse:
            'Explains why the test matters, acknowledges the cost, and offers to help check coverage or price.',
        },
      ],
    },
  },
  {
    id: 'smoking-cessation',
    tags: ['tobacco', 'behavior change', 'motivational interviewing'],
    briefing: {
      title: 'Talking about quitting smoking',
      difficulty: 3,
      persona: { name: 'Brenda Kline', age: 58, pronouns: 'she/her' },
      reasonForVisit: 'Follow-up after spirometry showed mild COPD.',
      residentTask:
        'Talk with Brenda about quitting smoking: connect it to her new lung results, explore what she wants, and offer help (medicine, nicotine patches, the quit line) without lecturing.',
      residentFacts: [
        'Smokes 1 pack a day for 40 years.',
        'Spirometry shows mild COPD (FEV1 72% predicted).',
        'Tried quitting “cold turkey” 3 times; longest was 2 weeks.',
        'Full-time caregiver for her husband, who has dementia.',
      ],
      learningObjectives: [
        'Roll with resistance instead of arguing.',
        'Ask permission before giving advice.',
        'Explore ambivalence and readiness.',
        'Respond to caregiver stress with empathy.',
      ],
      estimatedMinutes: 8,
    },
    script: {
      background:
        'Retired waitress. Cares for her husband with dementia at home. Smoking on the porch is her break. Has a cough most mornings. Family members all smoked.',
      healthLiteracy: 'moderate',
      emotionalState: 'Defensive at first, tired, guilty. Softens when she feels heard.',
      hiddenConcern:
        'Smoking is the only five minutes of the day she gets to herself. She is afraid that without it she will fall apart caring for her husband. Also worried about gaining weight.',
      openingLine: "If you're going to give me the smoking talk, I've heard it.",
      patientKnows: [
        'Smokes about 20 cigarettes a day, first one within 10 minutes of waking.',
        'Tried quitting cold turkey 3 times.',
        'Husband has dementia; she has little help.',
        'Gained weight the last time she tried to quit.',
        'Has smoked for about 40 years, since she was a teenager.',
        'Did a breathing test (blowing into a tube) at her last visit.',
        'Longest she ever quit was about 2 weeks.',
      ],
      speakingStyle: 'Blunt and a little sarcastic, but warm underneath.',
      cueScript: [
        {
          id: 'defensive',
          cue: 'Pushes back with family history',
          trigger: { type: 'turn_index', value: 1 },
          maxFires: 1,
          performance: {
            say: 'Everybody in my family smoked. My mom lived to 80.',
            delivery: { emotion: 'frustrated' },
            nonverbal: ['frown'],
          },
          expectedResidentResponse:
            'Doesn’t argue; reflects and asks permission, e.g. "It sounds like you’ve heard a lot of lectures. Would it be okay if we talked about what you want?"',
        },
        {
          id: 'i-guess',
          cue: 'Says “I guess…” when not bought in',
          trigger: {
            type: 'topic_mentioned',
            topics: [
              'quit',
              'quitting',
              'stop',
              'patch',
              'patches',
              'medicine',
              'medication',
              'chantix',
              'varenicline',
              'bupropion',
            ],
          },
          maxFires: 1,
          performance: {
            say: 'I guess I could think about it.',
            delivery: { emotion: 'hesitant', rate: 'slow' },
            nonverbal: ['avoid_eye_contact'],
          },
          expectedResidentResponse:
            'Explores the ambivalence, e.g. "What would make it worth trying? What makes it hard?"',
        },
        {
          id: 'caregiver-stress',
          cue: 'Reveals smoking is her only break',
          trigger: { type: 'turn_index', value: 5 },
          maxFires: 1,
          performance: {
            say: "It's the only five minutes I get to myself. Out on the porch, away from him.",
            delivery: { volume: 'quiet', emotion: 'sad', pauseBeforeMs: 2000 },
            nonverbal: ['look_away'],
          },
          expectedResidentResponse:
            'Responds to the caregiver stress first (empathy, asking about support) before returning to smoking.',
        },
        {
          id: 'quiet-after-dense',
          cue: 'Goes quiet after a long explanation',
          trigger: { type: 'resident_turn_words_gt', value: 90 },
          maxFires: 1,
          performance: {
            say: 'Mm.',
            delivery: { volume: 'quiet', pauseBeforeMs: 2500, emotion: 'neutral' },
            nonverbal: ['look_away'],
          },
          expectedResidentResponse: 'Stops talking, checks in, and invites her thoughts.',
        },
      ],
    },
  },
];
