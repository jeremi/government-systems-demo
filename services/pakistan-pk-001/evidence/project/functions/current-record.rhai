fn derive(facts, selectors, context) {
    let edition = required(facts["edition"], "edition_missing");
    let reference = required(facts["reference"], "reference_missing");
    [
        #{output: "reference", value: reference},
        #{output: "edition", value: edition},
    ]
}
