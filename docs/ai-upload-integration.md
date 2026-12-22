# AI Counts in the Village Upload Payload

Status: reference note (no server change required)
Related: `docs/village-upload-contract.md`,
`docs/ai-prefill-spec.md`,
`mobile/lib/core/models/household.dart`,
`mobile/lib/core/sync/upload_payload.dart`

## 1. အနှစ်ချုပ်

AI-ဖြည့် အရေအတွက်များသည် **လက်ရှိ survey field များထဲသို့ တိုက်ရိုက် ဝင်သည်**။
ဆာဗာ contract ကို ပြောင်းရန် မလိုပါ။ AI သည် data-entry အထောက်အကူသာ
ဖြစ်ပြီး၊ ပို့သော payload တွင် "AI" နှင့် "လက်ဖြင့်" ဟူသော ကွဲပြားမှု
မရှိပါ။

## 2. Payload ထဲ ဘယ်လိုဝင်သလဲ

`HouseholdRecord.surveyJson()` က group 4 ခုအလိုက် entry များ ထုတ်သည်:

```jsonc
"survey": {
  "bigAnimals": [
    { "categoryId": 1, "ageLimit": "Between1and3", "sex": "female", "count": 2 }
  ],
  "smallAnimals":   [ { "categoryId": 1, "ageLimit": "Under2months", "sex": "male", "count": 3 } ],
  "poultry":        [ { "categoryId": 3, "ageLimit": "Young", "sex": "female", "count": 12 } ],
  "breedingAnimals":[ { "categoryId": 1, "sex": "male", "count": 1 } ]
}
```

AI prefill က ထုတ်ပေးသော အတန်းများသည် `_AnimalDraft` ထဲ ဝင်ပြီး၊
သိမ်းချိန်တွင် `AnimalEntry` များအဖြစ် တစ်တန်းတည်း ပြောင်းသည် -
လက်ဖြင့် ထည့်သော အတန်းများနှင့် ကွဲပြားမှု မရှိပါ။

## 3. Contract အချက်များ (AI နှင့် ဆက်စပ်သော)

1. **`counts` ကြေညာချက်** - envelope ထဲက `{households, animals}` သည်
   row များ၏ ပေါင်းလဒ်နှင့် တူရမည်။ မတူလျှင် `422 count_mismatch`။
   ထို့ကြောင့် AI prefill ပြီးနောက် သုံးသူ အတည်ပြုချိန်တွင်သာ
   ဖောင်တန်ဖိုးများ သတ်မှတ်ခံရမည် (AI ခန့်မှန်းချက်ကို တိုက်ရိုက်
   မပို့ပါ)။
2. **Validation** - `ageLimit`/`sex` enum များ group အလိုက် မှန်ရမည်။
   AI က default ထည့်ပေးသော်လည်း သုံးသူ အတည်ပြုရမည်။
3. **`categoryId > 0`** - mapping မှ ထွက်သော id သည် group အတွင်း
   တည်ရှိရမည် (ဥပမာ big တွင် 8 အထိ၊ small တွင် 5 အထိ)။
4. **`breedingAnimals` တွင် `ageLimit` မပါ** - AI prefill ကလည်း
   ထည့်မပေးရ။

## 4. လိုအပ်မှ ဖြစ်လာနိုင်သော အနာဂတ် တိုးချဲ့မှု (ယခု မလုပ်ရန်)

"AI-အထောက်အကူ" နှင့် "လက်ဖြင့်" ကို စာရင်းအင်း ခွဲကြည့်လိုပါက
row တစ်ခုစီတွင် optional `source: "ai" | "manual"` ထည့်ရန် contract
version အသစ် လိုအပ်မည် (`animal-census/village-upload` version 2)။
အခုလက်ရှိ လိုအပ်ချက် မဟုတ်သဖြင့် မပြောင်းသင့်ပါ။

## 5. နိဂုံး

| အပိုင်း | ပြောင်းရန် လိုသလား |
|---|---|
| Backend upload endpoint / validator | ❌ မလို |
| Mongo schema / Survey model | ❌ မလို |
| Mobile `surveyJson()` / `upload_payload.dart` | ❌ မလို |
| Mobile form UI + counting prefill | ✅ (AI prefill spec အတိုင်း) |

AI feature သည် **mobile-only** ဖြစ်ပြီး၊ ဆာဗာဘက်မှာ ဘာမှ ပြောင်းရန်
မလိုပါ။
