# Benchmark

`npm run benchmark` reads labels through the real pipeline and rules engine and compares the result with golden data. It exits with an error if any false violation appears.

By default it uses 60 **synthetic** labels (`syntheticLabels.ts`): clean, glossy foil with glare, curved bottle, tiny sachet, smudged inkjet in dim light, and imported sticker. Some carry a deliberate violation. They catch regressions. They do not show how well real packs are read.

## Use real labels

Put photos in a folder, each with a JSON file of the same name:

```json
{
  "stratum": "glossy_foil",
  "fields": {
    "net_quantity": "200 g",
    "mrp": "50.00",
    "manufacturing_date": "2026-08-12",
    "use_by_date": "2027-06",
    "batch_number": "B7794K",
    "fssai_license_number": "15577126383781",
    "country_of_origin": null
  },
  "violations": ["LM-PC-R06-QTY"]
}
```

`null` means the declaration is genuinely not on the pack. `violations` lists the rule IDs that are truly broken.

```bash
npm run benchmark -- --dir path/to/labels
```

Set `OFFLINE_MODE=false` and `GROQ_API_KEY` in the shell to measure the vision model instead of offline OCR. Aim for 50 to 100 labels spread over the strata.
