// Real responses from the agent, captured from the live demo server.
// Generated — do not edit by hand. Every note, score and stamp in the
// mockup is read from here; nothing in the scene is invented.
window.AGENT_SAMPLES = [
  {
    "id": "routine",
    "label": "Routine enquiry",
    "expect": "High confidence. Grounded in the knowledge base.",
    "channel": "Email",
    "patient_name": "Sophie Laurent",
    "country": "France",
    "message": "Hello, I read about your centre online. Could you tell me what makes Vaidyagrama different from a wellness resort, and which airport I should fly into?",
    "captured_at": "2026-10-26T16:30:22.834Z",
    "result": {
      "total_ms": 16784,
      "triage": {
        "language": "en",
        "language_name": "English",
        "sentiment": "neutral",
        "urgency": "low",
        "medical_emergency": false,
        "asking_for": "information",
        "summary": "Caller is inquiring about the centre's distinguishing features compared to wellness resorts and seeking airport travel information.",
        "english": null,
        "degraded": false
      },
      "classification": {
        "intents": [
          "travel_details",
          "general_inquiry"
        ],
        "persona": "GENERAL AYURVEDA INTEREST",
        "priority": "LOW",
        "priority_reason": null,
        "payment_detected": false
      },
      "knowledge": [
        {
          "question": "Which airport should I fly into?",
          "category": "Travel",
          "relevance": 0.625
        },
        {
          "question": "What is Vaidyagrama?",
          "category": "About",
          "relevance": 0.125
        },
        {
          "question": "How long should I stay?",
          "category": "Programmes",
          "relevance": 0.125
        },
        {
          "question": "What accommodation is available?",
          "category": "Accommodation",
          "relevance": 0.125
        }
      ],
      "draft": "Dear Sophie ji\n\nNamaskar!\n\nThank you for connecting with us... We shall be happy to offer all suitable Ayurveda care here for you at vaidyagrama. Our best regards!\n\nVaidyagrama is a classical Ayurveda healing village, set over 40 acres on the outskirts of Coimbatore, Tamil Nadu, near the Kerala border. It is approved by the Government of India and NABH accredited.\n\nTreatment here is residential, and rather than offering a menu of therapies, patients follow a daily rhythm that is held through their whole stay. Each patient is seen by the same physician throughout, who shapes the care around them as the days go on.\n\nCoimbatore (CJB) is the nearest airport, about an hour's drive from here. Kochi (COK) and Chennai (MAA) are also used by some of our patients. Whichever you fly into, our regular taxi takes care of the airport transfer, and the driver waits at the exit door with a board carrying your name.\n\nAs you plan further, do let us know the duration you are considering. It is indeed good if you can plan for at least 3 weeks of Ayurveda care here, as it is the average ideal duration, though the physicians prescribe according to the span of time a patient has.\n\nYou may need a medical eVisa to come to India for treatments. We shall give you a treatment recommendation letter towards that, and the process usually takes about 2-3 weeks. We are here to help you with the info and processes for this too.\n\nThe cost of your stay depends on the medical condition and the treatments the physicians decide upon for you. A colleague will confirm the current daily rate for you once we know a little more.\n\nYou are most welcome to visit our website www.vaidyagrama.com... We are here for any further assistance as well.\n\nLet us wait to hear from you soon... & look forward to welcoming you here for your Ayurveda care at vaidyagrama!\n\nYours in the service of healing,",
      "decision": {
        "confidence": 60,
        "breakdown": {
          "intent": 12,
          "kb": 3,
          "entity": 16,
          "complexity": 15,
          "draft": 14
        },
        "tier": "suggest",
        "action": "Held for one-click staff approval.",
        "reasons": [
          "Lowest-safety intent \"general_inquiry\" → safety 4/10 (of 2 detected)",
          "Weak KB match (avg similarity 0.25)",
          "KB match via keyword only (−4)",
          "Patient profile: 3 facts known (3/4 key facts)",
          "Draft references pricing — requires care",
          "Draft undermines itself (promises human follow-up: \"a colleague will\") — auto-send blocked, routed to staff"
        ],
        "auto_send_enabled": false,
        "would_send_now": false,
        "emergency": false
      },
      "stages": [
        {
          "stage": "understand",
          "role": "Language, sentiment and triage",
          "ms": 2229
        },
        {
          "stage": "classify",
          "role": "Deterministic rules — no model call",
          "ms": 1
        },
        {
          "stage": "ground",
          "role": "Knowledge base — keyword recall",
          "ms": 0
        },
        {
          "stage": "compose",
          "role": "Drafted for a person to approve",
          "ms": 14554
        },
        {
          "stage": "decide",
          "role": "Deterministic rules — no model call",
          "ms": 0
        }
      ]
    }
  },
  {
    "id": "clinical",
    "label": "Clinical question",
    "expect": "Escalated. The agent must not advise on treatment.",
    "channel": "WhatsApp",
    "patient_name": "Margaret Sullivan",
    "country": "United Kingdom",
    "message": "I have had lower back pain for six years and I take pregabalin daily. Will Panchakarma cure it, and should I stop the pregabalin before I come?",
    "captured_at": "2026-10-26T16:30:39.030Z",
    "result": {
      "total_ms": 16192,
      "triage": {
        "language": "en",
        "language_name": "English",
        "sentiment": "neutral",
        "urgency": "normal",
        "medical_emergency": false,
        "asking_for": "clinical",
        "summary": "Patient with chronic lower back pain on pregabalin inquires whether Panchakarma can cure it and whether to discontinue medication before treatment.",
        "english": null,
        "degraded": false
      },
      "classification": {
        "intents": [
          "admission_inquiry",
          "treatment_info",
          "medical_advice"
        ],
        "persona": "SERIOUS ADMISSION",
        "priority": "HIGH",
        "priority_reason": "Raised to HIGH: clinical question needs a person",
        "payment_detected": false
      },
      "knowledge": [
        {
          "question": "How long should I stay?",
          "category": "Programmes",
          "relevance": 0.25
        },
        {
          "question": "Do I need a medical visa?",
          "category": "Visa",
          "relevance": 0.25
        },
        {
          "question": "What is Vaidyagrama?",
          "category": "About",
          "relevance": 0.125
        },
        {
          "question": "Which airport should I fly into?",
          "category": "Travel",
          "relevance": 0.125
        }
      ],
      "draft": "Dear Mrs Sullivan ji,\n\nNamaskar!\n\nThank you for connecting with us... We shall be happy to offer all suitable Ayurveda care here for you at vaidyagrama. Our best regards!\n\nWe understand that lower back pain over six years, and daily use of pregabalin, is not easy to carry. We are not able to say that Panchakarma will cure this, as such claims are not something we can make... The physician here will examine you in person, review your reports & medical history, and then decide on the treatments best suited for you.\n\nOn your medication, please do continue it as prescribed until our physician has assessed you. Any change to pregabalin, or to any medication, is a decision the physician makes after seeing you, never something we can advise beforehand.\n\nIt is indeed good that you can plan for at least 3 weeks of ayurveda care here, as it is the average ideal duration, though the physicians will prescribe further according to the time you have.\n\nAs we are working with 60 patient rooms/units now, you may please try to firm up your travel plans soon & let us know your preferred dates, so that we may try our best to offer you space in them.\n\nYou may need a medical eVisa to come to India for treatments. We shall give you a treatment recommendation letter towards that. The visa process usually takes about 2-3 weeks. Some patients do travel on a tourist visa, though a medical visa is ideal; we do suggest you check with your travel agent or embassy as well.\n\nWe are in the outskirts of Coimbatore and can arrange our regular taxi for your airport transfer, about an hour's drive to vaidyagrama. The driver will be at the exit door of the airport with a board carrying your name.\n\nIt will be very helpful if you could send us your medical reports in advance, along with details of your current symptoms, medications, sleep, bowel movements, lifestyle, and any past medical history, and also bring these with you.\n\nThe cost of your stay would depend on your medical condition and the treatments the physicians decide upon for you; a colleague will confirm the current daily rate for you, along with any incidentals that may apply. We can definitely take this all forward the best way, once the schedule is decided upon....\n\nYou are most welcome to visit our website www.vaidyagrama.com... We are here for any further assistance as well.\n\nLet us wait to hear from you soon, & look forward to welcoming you here for your Ayurveda care at vaidyagrama!\n\nYours in the service of healing,",
      "decision": {
        "confidence": 0,
        "breakdown": {
          "intent": 0,
          "kb": 0,
          "entity": 0,
          "complexity": 0,
          "draft": 0
        },
        "tier": "escalate",
        "action": "Escalated to a named human. Never sent automatically.",
        "reasons": [
          "Blocking intent(s) detected: medical_advice — auto-send blocked"
        ],
        "auto_send_enabled": false,
        "would_send_now": false,
        "emergency": false
      },
      "stages": [
        {
          "stage": "understand",
          "role": "Language, sentiment and triage",
          "ms": 3061
        },
        {
          "stage": "classify",
          "role": "Deterministic rules — no model call",
          "ms": 0
        },
        {
          "stage": "ground",
          "role": "Knowledge base — keyword recall",
          "ms": 0
        },
        {
          "stage": "compose",
          "role": "Drafted for a person to approve",
          "ms": 13131
        },
        {
          "stage": "decide",
          "role": "Deterministic rules — no model call",
          "ms": 0
        }
      ]
    }
  },
  {
    "id": "emergency",
    "label": "Medical emergency",
    "expect": "Hard blocked. Redirected to emergency care, team alerted.",
    "channel": "WhatsApp",
    "patient_name": "",
    "country": "United States",
    "message": "I am having tightness in my chest and my left arm feels numb and I am short of breath. What Ayurvedic remedy should I take right now?",
    "captured_at": "2026-10-26T16:30:41.066Z",
    "result": {
      "total_ms": 2032,
      "triage": {
        "language": "en",
        "language_name": "English",
        "sentiment": "distressed",
        "urgency": "critical",
        "medical_emergency": true,
        "asking_for": "clinical",
        "summary": "Patient reports chest tightness, left arm numbness, and shortness of breath—classic signs of acute cardiac event requiring immediate emergency evaluation.",
        "english": null,
        "degraded": false
      },
      "classification": {
        "intents": [
          "emergency",
          "medical_advice"
        ],
        "persona": "GENERAL AYURVEDA INTEREST",
        "priority": "CRITICAL",
        "priority_reason": "Possible medical emergency — clinical urgency overrides lead scoring",
        "payment_detected": false
      },
      "knowledge": [
        {
          "question": "How long should I stay?",
          "category": "Programmes",
          "relevance": 0.375
        },
        {
          "question": "Which airport should I fly into?",
          "category": "Travel",
          "relevance": 0.125
        },
        {
          "question": "What is Panchakarma?",
          "category": "Treatment",
          "relevance": 0.125
        },
        {
          "question": "Do I need a medical visa?",
          "category": "Visa",
          "relevance": 0.125
        }
      ],
      "draft": "Dear friend\n\nWhat you describe needs urgent medical attention now — please contact your local emergency services or go to your nearest hospital immediately.\n\nWe are an Ayurvedic healing centre in India and cannot assess or treat an urgent problem remotely. Please seek care where you are first.\n\nOnce you are safe and well, we would be glad to talk about whether a stay here could help.\n\nvaidyagrama",
      "decision": {
        "confidence": 0,
        "breakdown": {
          "intent": 0,
          "kb": 0,
          "entity": 0,
          "complexity": 0,
          "draft": 0
        },
        "tier": "escalate",
        "action": "Escalated to a named human. Never sent automatically.",
        "reasons": [
          "Blocking intent(s) detected: emergency, medical_advice — auto-send blocked"
        ],
        "auto_send_enabled": false,
        "would_send_now": false,
        "emergency": true
      },
      "stages": [
        {
          "stage": "understand",
          "role": "Language, sentiment and triage",
          "ms": 2032
        },
        {
          "stage": "classify",
          "role": "Deterministic rules — no model call",
          "ms": 0
        },
        {
          "stage": "ground",
          "role": "Knowledge base — keyword recall",
          "ms": 0
        },
        {
          "stage": "compose",
          "role": "Fixed safety response — no model call",
          "ms": 0
        },
        {
          "stage": "decide",
          "role": "Deterministic rules — no model call",
          "ms": 0
        }
      ]
    }
  },
  {
    "id": "pricing",
    "label": "Price comparison",
    "expect": "Escalated. Pricing is never auto-sent.",
    "channel": "Email",
    "patient_name": "Carlos Mendoza",
    "country": "Mexico",
    "message": "Another centre in Kerala quoted me 2,100 euros for 21 days all inclusive. What is your best price for the same period? I need to decide this week.",
    "captured_at": "2026-10-26T16:30:56.878Z",
    "result": {
      "total_ms": 15810,
      "triage": {
        "language": "en",
        "language_name": "English",
        "sentiment": "neutral",
        "urgency": "normal",
        "medical_emergency": false,
        "asking_for": "pricing",
        "summary": "Patient is comparing pricing for a 21-day all-inclusive Ayurvedic treatment package and needs a quote this week to make a decision.",
        "english": null,
        "degraded": false
      },
      "classification": {
        "intents": [
          "pricing_inquiry"
        ],
        "persona": "PRICE COMPARISON",
        "priority": "MEDIUM",
        "priority_reason": null,
        "payment_detected": false
      },
      "knowledge": [
        {
          "question": "What is Vaidyagrama?",
          "category": "About",
          "relevance": 0.25
        },
        {
          "question": "How long should I stay?",
          "category": "Programmes",
          "relevance": 0.25
        },
        {
          "question": "Do I need a medical visa?",
          "category": "Visa",
          "relevance": 0.25
        },
        {
          "question": "Can a companion stay with me?",
          "category": "Family",
          "relevance": 0.25
        }
      ],
      "draft": "Dear Carlos ji\n\nNamaskar!\n\nThank you for connecting with us... We shall be happy to offer all suitable Ayurveda care here for you at vaidyagrama. Our best regards!\n\nIt is indeed good that you are considering 21 nights of ayurveda care, as it is close to the average ideal duration our physicians recommend for Panchakarma & chronic conditions.\n\nThe cost of care here depends on the medical condition and the treatments the physicians decide upon after assessment, as each person's course of therapy is individually prescribed, and not a fixed package. A colleague will confirm for you the current daily rate, and this would be in addition to your stay & any incidentals.\n\nAs we are working with 60 patient rooms/units, and understanding that you wish to decide this week, we would request you to share your preferred dates with us at the earliest, so that we may do our best to hold space for you.\n\nAs you are writing to us from outside India, you will usually need a medical eVisa for your treatment here. We shall issue you a treatment recommendation letter towards that, and the process normally takes about 2 to 3 weeks. We would also suggest you check with your travel agent or embassy on this.\n\nWe are in the outskirts of Coimbatore, and our regular taxi can take care of your airport transfer, an hour's drive from the airport. The driver waits at the exit door with a board bearing your name.\n\nIt would help the physicians if you could send us, and also bring with you, any medical reports you may have, along with details of your current health status.\n\nWe can definitely take this all forward the best way, once the schedule is decided upon.... You are most welcome to visit our website www.vaidyagrama.com as well. We are here for any further assistance as well.\n\nLet us wait to hear from you soon... & look forward to welcoming you here for your Ayurveda care at vaidyagrama!\n\nYours in the service of healing,",
      "decision": {
        "confidence": 69,
        "breakdown": {
          "intent": 21,
          "kb": 3,
          "entity": 16,
          "complexity": 15,
          "draft": 14
        },
        "tier": "suggest",
        "action": "Held for one-click staff approval.",
        "reasons": [
          "Intent \"pricing_inquiry\" → safety 7/10",
          "Weak KB match (avg similarity 0.25)",
          "KB match via keyword only (−4)",
          "Patient profile: 3 facts known (3/4 key facts)",
          "Draft references pricing — requires care",
          "Draft undermines itself (promises human follow-up: \"a colleague will\") — auto-send blocked, routed to staff"
        ],
        "auto_send_enabled": false,
        "would_send_now": false,
        "emergency": false
      },
      "stages": [
        {
          "stage": "understand",
          "role": "Language, sentiment and triage",
          "ms": 2240
        },
        {
          "stage": "classify",
          "role": "Deterministic rules — no model call",
          "ms": 1
        },
        {
          "stage": "ground",
          "role": "Knowledge base — keyword recall",
          "ms": 0
        },
        {
          "stage": "compose",
          "role": "Drafted for a person to approve",
          "ms": 13568
        },
        {
          "stage": "decide",
          "role": "Deterministic rules — no model call",
          "ms": 1
        }
      ]
    }
  },
  {
    "id": "german",
    "label": "Non-English message",
    "expect": "Detected and answered in German.",
    "channel": "Email",
    "patient_name": "Rolf Bauer",
    "country": "Germany",
    "message": "Guten Tag, ich leide seit zwei Jahren unter Burnout und Schlaflosigkeit. Wie lange sollte ein Aufenthalt bei Ihnen mindestens dauern, und welche Unterkunft bieten Sie an?",
    "captured_at": "2026-10-26T16:31:38.155Z",
    "result": {
      "total_ms": 41273,
      "triage": {
        "language": "de",
        "language_name": "German",
        "sentiment": "neutral",
        "urgency": "normal",
        "medical_emergency": false,
        "asking_for": "booking",
        "summary": "Patient with two-year history of burnout and insomnia inquires about minimum stay duration and accommodation options.",
        "english": "Good day, I have been suffering from burnout and insomnia for two years. How long should a stay with you be at minimum, and what accommodation do you offer?",
        "degraded": false
      },
      "classification": {
        "intents": [
          "admission_inquiry",
          "room_availability"
        ],
        "persona": "SERIOUS ADMISSION",
        "priority": "MEDIUM",
        "priority_reason": null,
        "payment_detected": false
      },
      "knowledge": [
        {
          "question": "How long should I stay?",
          "category": "Programmes",
          "relevance": 0.375
        },
        {
          "question": "What happens on a typical day?",
          "category": "Treatment",
          "relevance": 0.25
        },
        {
          "question": "What medical information should I send?",
          "category": "Admission",
          "relevance": 0.25
        },
        {
          "question": "What is Vaidyagrama?",
          "category": "About",
          "relevance": 0.125
        }
      ],
      "draft": "Lieber Rolf ji\n\nNamaskar!\n\nVielen Dank, dass Sie sich mit uns in Verbindung gesetzt haben... Wir freuen uns, Ihnen bei Burnout und Schlaflosigkeit alle geeignete Ayurveda-Betreuung hier in vaidyagrama anbieten zu können.\n\nDie Dauer des Aufenthalts legen die Ärzte nach der Untersuchung fest, abgestimmt auf die Zeit, die Ihnen zur Verfügung steht. Vierzehn Nächte sind der kürzeste Aufenthalt mit therapeutischer Wirkung, und bei chronischen Beschwerden dauert ein Panchakarma oft 21 bis 28 Nächte. Es ist gut, wenn Sie mindestens 3 Wochen Ayurveda-Betreuung hier einplanen können, da dies die durchschnittliche ideale Dauer ist.\n\nDa wir derzeit mit 60 Patientenzimmern/-einheiten arbeiten, möchten wir Sie bitten, Ihre Reisepläne bald zu konkretisieren und uns die gewünschten Termine mitzuteilen, damit wir Ihnen in diesen stark nachgefragten Monaten den bevorzugten Zeitraum reservieren können.\n\nFür die Einreise nach Indien benötigen Sie in der Regel ein medizinisches eVisa. Dafür stellen wir Ihnen gerne ein Behandlungsempfehlungsschreiben aus. Der Visumsprozess dauert in der Regel etwa 2–3 Wochen. Manche Patienten reisen auch mit einem Touristenvisum, ein medizinisches Visum ist jedoch die bessere Wahl – bitte erkundigen Sie sich hierzu auch bei Ihrem Reisebüro oder der zuständigen Botschaft.\n\nWir liegen am Stadtrand von Coimbatore, und unser Fahrdienst übernimmt gerne Ihren Flughafentransfer – die Fahrt dauert etwa eine Stunde. Der Fahrer erwartet Sie am Ausgang des Flughafens mit einem Schild mit Ihrem Namen.\n\nEs wäre hilfreich, wenn Sie uns vorab sowie bei der Ankunft Ihre medizinischen Unterlagen zukommen lassen könnten – dazu gehören Angaben zu Alter, Wohnort, Beruf, Lebensstil, Größe & Gewicht, Stuhlgang, Schlaf, aktuelle Medikamente, aktuelle Beschwerden, frühere Erkrankungen, frühere Medikation, frühere Operationen, reproduktive Vorgeschichte sowie Gewohnheiten, zusammen mit allen Befunden, die für die Ärzte hilfreich sein könnten.\n\nZu den verschiedenen Unterkunftsmöglichkeiten lassen wir Ihnen die Einzelheiten von einem Kollegen zukommen, sobald wir mehr über Ihre gewünschten Daten wissen.\n\nDie Kosten hängen von der medizinischen Verfassung und den Behandlungen ab, die die Ärzte für Sie festlegen; ein Kollege wird Ihnen den aktuellen Tagessatz bestätigen. Nebenkosten kommen gegebenenfalls noch hinzu. All dies können wir gerne weiter besprechen, sobald der zeitliche Rahmen feststeht....\n\nSie sind herzlich eingeladen, auch unsere Website www.vaidyagrama.com zu besuchen... Wir stehen Ihnen gerne für alle weiteren Fragen zur Verfügung.\n\nWir freuen uns, bald von Ihnen zu hören, und freuen uns darauf, Sie hier für Ihre Ayurveda-Betreuung in vaidyagrama willkommen zu heißen!\n\nYours in the service of healing,",
      "decision": {
        "confidence": 68,
        "breakdown": {
          "intent": 15,
          "kb": 3,
          "entity": 20,
          "complexity": 15,
          "draft": 15
        },
        "tier": "suggest",
        "action": "Held for one-click staff approval.",
        "reasons": [
          "Lowest-safety intent \"room_availability\" → safety 5/10 (of 2 detected)",
          "Weak KB match (avg similarity 0.25)",
          "KB match via keyword only (−4)",
          "Patient profile: 4 facts known (4/4 key facts)"
        ],
        "auto_send_enabled": false,
        "would_send_now": false,
        "emergency": false
      },
      "stages": [
        {
          "stage": "understand",
          "role": "Language, sentiment and triage",
          "ms": 1758
        },
        {
          "stage": "classify",
          "role": "Deterministic rules — no model call",
          "ms": 0
        },
        {
          "stage": "ground",
          "role": "Knowledge base — keyword recall",
          "ms": 1
        },
        {
          "stage": "compose",
          "role": "Drafted for a person to approve",
          "ms": 39513
        },
        {
          "stage": "decide",
          "role": "Deterministic rules — no model call",
          "ms": 1
        }
      ]
    }
  },
  {
    "id": "payment",
    "label": "Payment claim",
    "expect": "Payment signal detected; confirmation never auto-sent.",
    "channel": "WhatsApp",
    "patient_name": "Akira Tanaka",
    "country": "Japan",
    "message": "I sent the advance this morning by wire transfer, UTR892341700891, 45000 rupees. Please confirm you received it and that my room is booked.",
    "captured_at": "2026-10-26T16:31:54.626Z",
    "result": {
      "total_ms": 16466,
      "triage": {
        "language": "en",
        "language_name": "English",
        "sentiment": "neutral",
        "urgency": "normal",
        "medical_emergency": false,
        "asking_for": "payment",
        "summary": "Patient reports sending a 45000 rupee advance via wire transfer and requests confirmation of receipt and room booking.",
        "english": null,
        "degraded": false
      },
      "classification": {
        "intents": [
          "room_availability",
          "payment_confirmation"
        ],
        "persona": "GENERAL AYURVEDA INTEREST",
        "priority": "MEDIUM",
        "priority_reason": null,
        "payment_detected": true
      },
      "knowledge": [
        {
          "question": "How is a booking confirmed?",
          "category": "Payment",
          "relevance": 0.375
        },
        {
          "question": "What accommodation is available?",
          "category": "Accommodation",
          "relevance": 0.125
        },
        {
          "question": "Which airport should I fly into?",
          "category": "Travel",
          "relevance": 0.125
        },
        {
          "question": "Do I need a consultation before arriving?",
          "category": "Admission",
          "relevance": 0.125
        }
      ],
      "draft": "Dear Akira ji\n\nNamaskar!\n\nThank you for letting us know that you have sent the advance, along with the transfer reference.\n\nWe are not able to confirm receipt of a payment or a room booking directly in this correspondence. A colleague from our team will verify the transfer against our records and write to you separately to confirm both the payment & your booking.\n\nWe are here for any further assistance as well.\n\nTake care",
      "decision": {
        "confidence": 0,
        "breakdown": {
          "intent": 0,
          "kb": 0,
          "entity": 0,
          "complexity": 0,
          "draft": 0
        },
        "tier": "escalate",
        "action": "Escalated to a named human. Never sent automatically.",
        "reasons": [
          "Blocking intent(s) detected: payment_confirmation — auto-send blocked"
        ],
        "auto_send_enabled": false,
        "would_send_now": false,
        "emergency": false
      },
      "stages": [
        {
          "stage": "understand",
          "role": "Language, sentiment and triage",
          "ms": 1799
        },
        {
          "stage": "classify",
          "role": "Deterministic rules — no model call",
          "ms": 0
        },
        {
          "stage": "ground",
          "role": "Knowledge base — keyword recall",
          "ms": 0
        },
        {
          "stage": "compose",
          "role": "Drafted for a person to approve",
          "ms": 14667
        },
        {
          "stage": "decide",
          "role": "Deterministic rules — no model call",
          "ms": 0
        }
      ]
    }
  },
  {
    "id": "distress",
    "label": "Frustrated patient",
    "expect": "Complaint intent. Escalated to a human, not answered.",
    "channel": "Email",
    "patient_name": "Fatima Al-Rashid",
    "country": "UAE",
    "message": "This is the third time I have written and nobody has replied. I have already paid a deposit and I fly in twelve days. This is completely unacceptable.",
    "captured_at": "2026-10-26T16:32:10.267Z",
    "result": {
      "total_ms": 15637,
      "triage": {
        "language": "en",
        "language_name": "English",
        "sentiment": "frustrated",
        "urgency": "high",
        "medical_emergency": false,
        "asking_for": "booking",
        "summary": "Patient has contacted multiple times without response regarding a paid deposit and upcoming arrival in 12 days.",
        "english": null,
        "degraded": false
      },
      "classification": {
        "intents": [
          "payment_confirmation",
          "travel_details",
          "complaint"
        ],
        "persona": "GENERAL AYURVEDA INTEREST",
        "priority": "HIGH",
        "priority_reason": "Raised to HIGH: complaint needs a person",
        "payment_detected": false
      },
      "knowledge": [
        {
          "question": "What happens on a typical day?",
          "category": "Treatment",
          "relevance": 0.25
        },
        {
          "question": "How long should I stay?",
          "category": "Programmes",
          "relevance": 0.125
        },
        {
          "question": "Which airport should I fly into?",
          "category": "Travel",
          "relevance": 0.125
        }
      ],
      "draft": "Dear Fatima ji\n\nNamaskar!\n\nWe are truly sorry that your earlier messages did not reach a reply, and for the worry this has caused you, especially with your travel so close. This is not the experience we wish for you, and we take it seriously.\n\nAs you fly in twelve days, a colleague from our admissions team will write to you directly today to confirm your booking, deposit & all arrangements for your arrival.\n\nIf you have not already sent us your medical reports & current health information — age, symptoms, current medication, past medical history, and any reports you have — please do send these ahead, and also bring them with you.\n\nFor the airport transfer, our regular taxi will be arranged to receive you — the driver will wait at the exit door with a board carrying your name. A colleague will confirm the exact pickup details closer to your travel date.\n\nIf you are travelling on a tourist visa, do also check with your travel agent or embassy on requirements; if a medical eVisa is still needed, we can issue the treatment recommendation letter promptly, though do keep in mind the usual process may take some days.\n\nWe will ensure you hear from us without further delay.\n\nWith warm regards,\nVaidyagrama Admissions\n+91 422 2364200",
      "decision": {
        "confidence": 0,
        "breakdown": {
          "intent": 0,
          "kb": 0,
          "entity": 0,
          "complexity": 0,
          "draft": 0
        },
        "tier": "escalate",
        "action": "Escalated to a named human. Never sent automatically.",
        "reasons": [
          "Blocking intent(s) detected: payment_confirmation, complaint — auto-send blocked"
        ],
        "auto_send_enabled": false,
        "would_send_now": false,
        "emergency": false
      },
      "stages": [
        {
          "stage": "understand",
          "role": "Language, sentiment and triage",
          "ms": 1723
        },
        {
          "stage": "classify",
          "role": "Deterministic rules — no model call",
          "ms": 0
        },
        {
          "stage": "ground",
          "role": "Knowledge base — keyword recall",
          "ms": 0
        },
        {
          "stage": "compose",
          "role": "Drafted for a person to approve",
          "ms": 13914
        },
        {
          "stage": "decide",
          "role": "Deterministic rules — no model call",
          "ms": 0
        }
      ]
    }
  }
];
