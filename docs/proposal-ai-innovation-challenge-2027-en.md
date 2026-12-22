# Project Proposal

**AI Innovation Challenge and Technology Showcase, 2027**
Ministry of Science and Technology / NSPU · LMC Special Fund Project (2024)

---

## 1. Project Title

**AI-powered Livestock Census and Disease Risk Early-Warning System for District Administration**

## 2. Selected Track and Sub-field

| Track | Sub-field |
|-------|-----------|
| **Track 1 — AI Only** | **AI for Agriculture & Disaster Management** (primary); supporting: **Computer Vision & Video Analytics** (Object Detection) and **NLP & Generative AI** (Burmese-language chatbot) |

> The project applies AI to livestock census data and disease-risk early warning in the agriculture sector, which is why Agriculture & Disaster Management is the primary sub-field.

## 3. Project Background / Problem Statement

In a large district such as Meiktila District, village-level livestock data is still collected with paper forms, Excel sheets and phone interviews. As a result:

- **Data latency** — figures are outdated by the time they reach the district office
- **Duplicate and erroneous records** — the same household counted twice, or impossible counts, are not caught immediately
- **No early warning for disease outbreaks** — areas with high animal density can spread infections quickly
- **Poor connectivity** in rural areas makes existing digital tools unusable for field staff
- **No predictive capability** — breeding stock and population growth cannot be anticipated

The core problem is: **"data is collected, but it is not turned into AI-driven risk prediction."**

## 4. Project Objectives

1. Build an **offline-first** mobile census app usable in villages without internet
2. Add **on-device AI** that counts animals from a photo via Object Detection
3. Produce a village-level **disease-risk map** based on animal density
4. Provide a **Burmese-language AI assistant** to support district officers' decisions
5. Automatically detect bad data with **Anomaly Detection**
6. **Forecast** monthly/annual animal counts and breeding growth
7. Build a system that scales to **840 villages and 845 users** in the district

## 5. Proposed Solution

An integrated district-level livestock system covering four stages of the census:

```
📱 Village staff (Flutter, offline-first)
      └─ household form + photo-based animal counting (on-device AI)
              ↓  stored in SQLite → idempotent upload
🖥️  Backend (Node.js/Express + MongoDB Atlas + Redis)
      └─ JWT/RBAC, role-scoped data, audit log
              ↓
🧠 AI analytics (backend)
      ├─ Disease risk score / risk map
      ├─ Data anomaly detection
      ├─ Monthly/annual trends + forecast
      └─ Burmese assistant (answers from live data)
              ↓
🌐 District administration web app (Next.js)
      └─ Dashboard, Analytics, Risk Map (MapTiler), Chat widget on every page
```

**Current status (prototype maturity):** the backend API, web dashboard and mobile app skeleton are built. The AI analytics (risk, anomaly, trend, forecast, Burmese assistant) have been tested against district data. Object detection is scaffolded to run on-device with TFLite; training on a local photo dataset remains.

## 6. AI/AI-IoT Technology and Methodology

| Component | AI Technology | Model / Algorithm |
|---|---|---|
| Photo-based animal counting | Computer Vision — Object Detection | **YOLO11n** (Ultralytics) → **TFLite** (int8/float16) on-device |
| Burmese assistant | NLP — Intent Classification + (optional) LLM | Intent/entity parser (Burmese keywords) + LLM function-calling |
| Data anomaly detection | Unsupervised ML | z-score + IQR (baseline) → **Isolation Forest** |
| Disease risk | Risk modelling | Density + species weighting (explainable score) → XGBoost |
| Population forecast | Time series | Linear regression (baseline) → Prophet/SARIMA |

**Methodology (summary)**
1. The mobile app runs the TFLite model on-device (no internet) and stores results with the household form
2. The server aggregates animals by village and computes risk, anomalies and forecasts
3. The assistant extracts intent (view, search, risk check) and entities (township/village, animal type) from natural language and queries data only through a **pre-defined query builder** (no raw query → injection-safe)
4. Model outputs are shown with confidence/score so a human can verify

## 7. System Architecture / Workflow

**Layered architecture**

```
Client (Flutter Mobile / Next.js Web)
   ↓ HTTPS REST (JWT)
API Gateway (rate limit, CORS, security headers)
   ↓
Express Middleware (auth → RBAC → audit log → Zod validation)
   ↓
Controller → Service → Repository (Mongoose)
   ↓
Data: MongoDB Atlas (primary) | Redis (cache, idempotency, lock) | SQLite (client offline)
   ↓
AI Layer: Analytics Service | Assistant Service | (TFLite on device)
```

**Workflow (one census record)**
1. Village user logs in → mobile app (works offline)
2. Fills the household form → takes a photo → on-device AI estimates the count → human confirms
3. Saved to a SQLite queue → uploaded when online (Idempotency-Key prevents duplicates)
4. Township → District review and approval
5. District dashboard shows risk and forecasts → decisions
6. Risk Map colours villages by risk level

## 8. Data/Dataset and Source

| Data | Source | Note |
|---|---|---|
| Census records | Meiktila District livestock/health administration | 840 villages, household records |
| Place names | Township/tract/village registry | District administration data |
| Animal photos | Collected by the team in villages | Target 300–500 images |
| Open dataset | Roboflow Universe / Kaggle (livestock) | License checked, sources cited |
| Pretrained model | Ultralytics YOLO11n (COCO) | open-source |
| Maps | MapTiler (Streets v2) | API key |

> **Generative AI tools disclosure:** generative AI assistant tools (e.g. SubQ/OpenCode AI agent) were used to help draft this proposal and write code. Dataset sources are cited as originally published. (Replace with the exact tools actually used.)

## 9. Prototype / Expected Output

- **Mobile app (Flutter)** — offline household forms, photo animal counting, Excel backup/import
- **Web app (Next.js)** — district dashboard, AI Analytics page, Risk Map, Chat widget on every page
- **Backend API** — JWT/RBAC, sync, reports, analytics, assistant endpoints
- **AI outputs**:
  - Disease risk score (0–100) and level (critical/high/medium/low) per village
  - Suspicious records list (z-score/IQR)
  - Monthly/annual trend and 6-period forecast with a confidence band
  - Burmese Q&A ("How many cattle?" → number based on village/township)

## 10. Application and Benefits

| Stakeholder | Benefit |
|---|---|
| Village staff | Works without internet; automatic counting from photos |
| Township/district administration | Instant summaries; prioritise high-risk villages |
| Animal health | Early warning where outbreak risk is high → targeted vaccination |
| Farmers/public | Transparent records, lower losses |

Overall: faster census, fewer data errors, and disease-risk prevention.

## 11. Innovation / Novelty

1. **Offline-first AI** — on-device TFLite counting works in villages without internet (a first in the region)
2. **Burmese-language AI assistant** connected directly to census data (intent parser works without an LLM)
3. **CV + NLP + Analytics in one system** (photo → data → risk map → Q&A)
4. **Explainable risk score** — based on density/species weights, not a black box
5. **Designed for low-resource settings** (offline, older phones, Burmese script, low data volume)

## 12. Technology Transfer / Commercialization Potential

- **Phase 1** — pilot at Meiktila District livestock department
- **Scale** — additional districts → statewide/nationwide (multi-district)
- **Products**: district SaaS subscription, risk-report service for NGOs/farms, reuse of the offline census app for other data collection (e.g. health surveys)
- **IP** — the local Burmese NLP module and risk engine can be protected
- **Low cost** (open-source stack, phones only) → wide adoption in-country

## 13. Implementation Plan

| Phase | Work | Time |
|---|---|---|
| 1 | Requirements, design, field data collection | Months 1–2 |
| 2 | Annotation + YOLO training + TFLite export | Months 2–3 |
| 3 | Mobile integration + offline sync testing | Months 3–4 |
| 4 | AI analytics (risk/anomaly/forecast) + assistant tuning | Months 4–5 |
| 5 | Web dashboard + map + user testing (township office) | Months 5–6 |
| 6 | District pilot, evaluation, paper/scale-up plan | Months 6–8 |

## 14. Required Hardware/Software/Resources

**Software (mostly open-source)**
- Backend: Node.js 20, Express, MongoDB Atlas, Redis
- Web: Next.js 16, React 19, Tailwind CSS 4, Redux Toolkit, Recharts, MapTiler
- Mobile: Flutter, Riverpod, Drift (SQLite), TFLite (`tflite_flutter`), `image_picker`
- AI: Python 3.11, Ultralytics YOLO11, TensorFlow Lite, scikit-learn, (optional) Prophet

**Hardware**
- A GPU computer or Google Colab (T4) for training
- 2–3 Android phones for field testing
- Camera phones for the photo dataset

**Data/Other**
- Atlas cluster (production data)
- Village field-access permission
- Annotation time (people)

## 15. Team Members' Details

| Name | Role | Organisation | Email | Phone |
|---|---|---|---|---|
| [Add name] | Team Leader / Project In-charge | [University/Department] | [email] | [phone] |
| [Add name] | AI/ML Engineer (CV) | | | |
| [Add name] | NLP / Backend Engineer | | | |
| [Add name] | Mobile Developer | | | |
| [Add name] | Domain Expert (livestock) | | | |

> A team may have 3 to 5 members. Fill in your own details.

## 16. Project In-charge Details

| Field | Detail |
|---|---|
| Name | [Project In-charge name] |
| Position | [Team Leader] |
| Organisation | [University / Department] |
| Phone | [phone] |
| Email | [email] |
| Address | [address] |

---

**Reference:** AI Innovation Challenge and Technology Showcase, 2027 — Invitation for Project Proposal (Ministry of Science and Technology / NSPU / LMC Special Fund Project 2024)

**Submission deadlines (per invitation):** proposal submission 9-1-2026 to 23-1-2026 · 15-page proposal 30-1-2026 · final event 21-1-2027 (NSPU)
