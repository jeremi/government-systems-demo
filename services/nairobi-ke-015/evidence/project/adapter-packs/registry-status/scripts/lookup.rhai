// Generated from the compiled registry. Review before changing.
fn select_fields(exchange) {
    let inputs = exchange.body;
    if inputs.contains("by-permit-reference--permit-reference") { return "businessName,category,office,permitReference,revocationReason,status,ubpReference,validFrom,validUntil"; }
    throw "unsupported source selector profile";
}

fn prepare_request(exchange) {
    let inputs = exchange.body;
    if inputs.contains("by-permit-reference--permit-reference") { return #{selector: "by-permit-reference", values: #{"permitReference": inputs["by-permit-reference--permit-reference"]}}; }
    throw "unsupported source selector profile";
}

fn project_response(exchange) {
    let record = exchange.body["data"]["domainData"];
    let projected = #{};
    if record.contains("businessName") { projected["businessName"] = record["businessName"]; }
    if record.contains("category") { projected["category"] = record["category"]; }
    if record.contains("office") { projected["office"] = record["office"]; }
    if record.contains("permitReference") { projected["permitReference"] = record["permitReference"]; }
    if record.contains("revocationReason") { projected["revocationReason"] = record["revocationReason"]; }
    if record.contains("status") { projected["status"] = record["status"]; }
    if record.contains("ubpReference") { projected["ubpReference"] = record["ubpReference"]; }
    if record.contains("validFrom") { projected["validFrom"] = record["validFrom"]; }
    if record.contains("validUntil") { projected["validUntil"] = record["validUntil"]; }
    #{data: #{domainData: projected}}
}

// Identity is checked once, before facts can feed any question.
fn lookup(exchange) {
    let inputs = exchange.properties["bregEvidenceInputs"];
    let record = exchange.body["data"]["domainData"];
    if inputs.contains("by-permit-reference--permit-reference") {
        if record["permitReference"] == () || type_of(record["permitReference"]) != type_of(inputs["by-permit-reference--permit-reference"]) || record["permitReference"] != inputs["by-permit-reference--permit-reference"] { throw "source_protocol_error"; }
    } else { throw "unsupported source selector profile"; }
    if !record.contains("revocationReason") { throw "source_protocol_error"; }
    if !record.contains("validFrom") { throw "source_protocol_error"; }
    if !record.contains("validUntil") { throw "source_protocol_error"; }
    if record["businessName"] == () { return #{lookup: "no-match"}; }
    if record["category"] == () { return #{lookup: "no-match"}; }
    if record["office"] == () { return #{lookup: "no-match"}; }
    if record["permitReference"] == () { return #{lookup: "no-match"}; }
    if record["status"] == () { return #{lookup: "no-match"}; }
    if record["ubpReference"] == () { return #{lookup: "no-match"}; }
    let facts = #{"business-name": record["businessName"], "category": record["category"], "office": record["office"], "permit-reference": record["permitReference"], "status": record["status"], "ubp-reference": record["ubpReference"]};
    if record["revocationReason"] != () { facts["revocation-reason"] = record["revocationReason"]; }
    if record["validFrom"] != () { facts["valid-from"] = record["validFrom"]; }
    if record["validUntil"] != () { facts["valid-until"] = record["validUntil"]; }
    #{lookup: "matched", facts: facts}
}
fn is_unresolved(exchange) {
    exchange.headers["camelhttpresponsecode"] == 404
}
