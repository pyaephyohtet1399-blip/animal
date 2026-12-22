# AI Photo Count → Household Form Prefill (Spec)

Status: proposal (not implemented yet)
Related: `mobile/lib/core/ai/animal_detector.dart`,
`mobile/lib/features/counting/`, `backend/data/categories.json`,
`docs/village-upload-contract.md`

## 1. Goal / Scope

ဓာတ်ပုံမှ AI ရေတွက်ရလဒ်ကို အိမ်ထောင်စု ဖောင် (MC1–MC4) ထဲ
အလိုအလျောက် ဖြည့်ပေးခြင်း။ AI က **မျိုးစိတ် + အရေအတွက် (အကြမ်းဖျင်း)**
ကိုသာ ခန့်မှန်းပေးပြီး category / အသက် / ကျား-မ ကို သုံးသူက
အတည်ပြု ပြင်ဆင်သည်။

Non-goals:
- AI ရလဒ်ကို အတည်ပြုခြင်း မရှိဘဲ သိမ်းခြင်း
- ဖောင် validation ကို ကျော်ခြင်း
- ဓာတ်ပုံကို ဆာဗာသို့ ပို့ခြင်း (လက်ရှိ counting လိုပဲ ဖုန်းပေါ်တွင်သာ)

## 2. Flow

```
MC section header [AI ဖြင့် ဖြည့်ရန်]
  → camera / gallery (image_picker)
  → detector.detect(file)
  → Review bottom sheet (အတည်ပြု/ပြင်)
  → _drafts ထဲ အတန်းသစ် ထည့်
  → သိမ်းချိန် cross-check warning (blocking မဟုတ်)
```

## 3. Mapping: AnimalKind × Section → Category

အရေးကြီး: `categoryId` သည် group တစ်ခုစီအတွင်းသာ အဓိပ္ပာယ်ရှိသည်
(ဥပမာ `1` က big တွင် ဒေသနွား၊ small တွင် ဆိတ်)။ ထို့ကြောင့် mapping key သည်
**(section, kind)** ဖြစ်ရမည်။

### MC1 big

| Kind | ဖြစ်နိုင်သော categoryId | Default |
|---|---|---|
| cattle | 1 ဒေသနွား, 2 အသားစားနွား, 3 နို့စားနွား, 4 နွားနောက် | 1 |
| buffalo | 5 ဒေသကျွဲ, 6 နို့စားကျွဲ | 5 |

### MC2 small

| Kind | categoryId | Default |
|---|---|---|
| goat | 1 ဆိတ် | 1 |
| sheep | 2 သိုး | 2 |
| pig | 3 ဝက် | 3 |

### MC3 poultry

| Kind | ဖြစ်နိုင်သော categoryId | Default |
|---|---|---|
| chicken | 1 ဥစားကြက်, 2 အသားစားကြက်, 3 ဒေသကြက် | 3 |
| duck | 4 ဥစားဘဲ, 5 အသားစားဘဲ, 6 ဒေသဘဲ/ဓါတ် | 6 |

### MC4 breeding (ageLimit မရှိ)

| Kind | categoryId | Default |
|---|---|---|
| cattle | 1 ဒေသနွား | 1 |
| buffalo | 2 ဒေသကျွဲ, 3 နို့စားကျွဲ | 2 |
| pig | 4 ဝက် | 4 |
| goat | 5 ဆိတ် | 5 |
| sheep | 6 သိုး | 6 |

### စည်းမျဉ်းများ
- `AnimalKind.other` → auto-fill မလုပ် (group မသိနိုင်)။
- Default သည် အဖြစ်များဆုံး ဒေသမျိုးကွဲ ဖြစ်သည်; review sheet တွင်
  `categoriesProvider(group)` list ဖြင့် dropdown ပြ၍ သုံးသူ ပြောင်းနိုင်သည်။
- ageLimit default = group ၏ ပထမ option; sex default = group ၏ ပထမ option
  (breeding တွင် ageLimit မပါ)။

## 4. Review Sheet UI (ပုံစံ)

`showModalBottomSheet` (isScrollControlled)၊ ခေါင်းစဉ်: **"AI ရလဒ် အတည်ပြုရန်"**

```
┌──────────────────────────────────────────┐
│ AI ရလဒ် အတည်ပြုရန်                    ✕ │
│ [Demo mode banner - model မရှိလျှင်]      │
│                                          │
│ ☑ နွား     [− 2 +]   အမျိုးအစား ▾  ဒေသနွား │
│            အသက် ▾ ၁နှစ်အောက်   ကျား/မ ▾ အထီး │
│ ☑ ကျွဲ       [− 1 +]   အမျိုးအစား ▾  ဒေသကျွဲ │
│            အသက် ▾ ...        ကျား/မ ▾ ...  │
│                                          │
│ မှတ်ချက်: ရလဒ်ကို ကိုယ်တိုင် ပြန်စစ်ပါ။     │
│ ဓာတ်ပုံသည် ဆာဗာသို့ မပို့ပါ။                 │
├──────────────────────────────────────────┤
│ [ ပယ်ရန် ]        [ ဖောင်ထဲ ထည့်ရန် (2) ] │
└──────────────────────────────────────────┘
```

Row တစ်ခုချင်း:
- checkbox (ပါဝင်/မပါဝင်)
- မျိုးစိတ် label (မြန်မာ) + count stepper (0–99999)
- category dropdown (group စာရင်း)
- ageLimit dropdown (breeding မှ လွှဲ)
- sex dropdown

## 5. Apply Rules (`_drafts` ထဲ ထည့်ခြင်း)

- အတည်ပြုထားသော row တစ်ခုစီအတွက် `_AnimalDraft` တစ်ခု ဖန်တီး
  (group = section၊ categoryId၊ ageLimit၊ sex၊ count)။
- Edit mode တွင် လက်ရှိ record များအပြင် **အပိုအဖြစ် ထပ်ထည့်**သည် (အစားမထိုး)။
- ထည့်ပြီးနောက် `_showIssues = false`။
- User က နောက်မှ အတန်းကို ဖျက်/ပြင်နိုင်သည် (admin flow အတိုင်း)။

## 6. Cross-check (သိမ်းချိန် သတိပေးချက်)

Session အတွင်း AI ဖြည့်ခဲ့သော count များကို per (section, kind) သိမ်းထား:

- Form total < AI total → **warning**: "AI က နွား ၂ ကောင် တွေ့သည်၊
  ဖောင်တွင် ၁ ကောင် သာ ထည့်ထားသည်။ ပြန်စစ်ပါ။"
- Form total > AI total → info အဆင့်သာ ("AI ထက် ပိုထည့်ထားသည်")
- ကွာဟမှု ရှိရင် သိမ်းမီ confirm dialog (ဆက်လုပ်နိုင်၊ ပယ်နိုင်)

Blocking မဟုတ် - AI မှားနိုင်သောကြောင့် သုံးသူ ဆုံးဖြတ်ချက်ကို ချန်ထားသည်။

## 7. Edge Cases

| အခြေအနေ | လုပ်ဆောင်ချက် |
|---|---|
| ဓာတ်ပုံထဲ တိရစ္ဆာန် မတွေ့ | "တိရစ္ဆာန် မတွေ့ပါ" + ပြန်ကြိုးစားနိုင်သည် |
| Detection error | error message ပြ၊ ဖောင် မထိခိုက် |
| Demo detector | banner ပြ + ဆက်လုပ်ခွင့်ပြု |
| Category list မရ (offline၊ cache မရှိ) | prefill ကို ပိတ်၊ "အမျိုးအစား စာရင်း မရနိုင်ပါ" |
| ဖျက်ထားသော/မှားသော draft | user က အတန်း ဖျက်နိုင် (လက်ရှိ UI) |
| ဓာတ်ပုံ များစွာ | MVP တွင် တစ်ကြိမ် တစ်ပုံ; နောက် version တွင် sum |

## 8. Implementation Plan (Files)

| ဖိုင် | လုပ်ငန်း |
|---|---|
| `core/ai/category_mapping.dart` (အသစ်) | (section, kind) → candidates + default |
| `features/counting/prefill_review_sheet.dart` (အသစ်) | Review bottom sheet |
| `features/households/household_form_screen.dart` | section header ခလုတ်၊ prefill လက်ခံ၊ cross-check |
| `features/counting/counting_controller.dart` | ရှိပြီးသား `animalDetectorProvider` ကို ပြန်သုံး |

## 9. Tests

- Unit: mapping table (kind × section → candidates/default)
- Unit: cross-check စည်းမျဉ်း (under/over/none)
- Widget: review sheet - count stepper၊ dropdown၊ ထည့်/ပယ်
- Widget: form - prefill ပြီးနောက် drafts တိုးသွားကြောင်း

## 10. Open Questions

1. Category list ကို server cache မရှိချိန် offline တွင် ဘယ်လို ပြမလဲ?
2. Count stepper ကို AI ခန့်မှန်းချက်ထက် ဘယ်လောက် ပြင်ခွင့်ပြုမလဲ (လွတ်လပ်စွာ ပြင်နိုင်)?
3. အတန်း တစ်ခုတည်း (kind တစ်ခု) ကို category နှစ်မျိုး ကွဲချင်ရင် split လုပ်ခွင့် လိုမလို?
