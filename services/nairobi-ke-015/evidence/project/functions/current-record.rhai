fn required_string(facts, name) {
    if !facts.contains(name) || facts[name].type_of() != "string" || facts[name] == "" {
        throw name + "_missing";
    }
    facts[name]
}

fn derive(facts, selectors, context) {
    let fields = #{
        permitReference: required_string(facts, "permit-reference"),
        businessName: required_string(facts, "business-name"),
        ubpReference: required_string(facts, "ubp-reference"),
        category: required_string(facts, "category"),
        office: required_string(facts, "office"),
        status: required_string(facts, "status"),
        validFrom: "",
        validUntil: "",
        revocationReason: ""
    };
    if facts.contains("valid-from") || facts.contains("valid-until") {
        let valid_from = required_string(facts, "valid-from");
        let valid_until = required_string(facts, "valid-until");
        parse_date(valid_from);
        parse_date(valid_until);
        fields.validFrom = valid_from;
        fields.validUntil = valid_until;
    }
    if facts.contains("revocation-reason") {
        fields.revocationReason = required_string(facts, "revocation-reason");
    }
    [#{
        output: "permit",
        value: #{
            form: "reviewed-structured-value",
            schema: "urn:demo:schema:nairobi-permit:public-fields:v1",
            fields: fields
        }
    }]
}
