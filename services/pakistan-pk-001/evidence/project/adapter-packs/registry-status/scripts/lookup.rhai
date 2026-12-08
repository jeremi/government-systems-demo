// Generated from the compiled registry. Review before changing.
fn select_fields(exchange) {
    let inputs = exchange.body;
    if inputs.contains("by-reference--reference") { return "edition,publicationStatus,reference"; }
    throw "unsupported source selector profile";
}

fn prepare_request(exchange) {
    let inputs = exchange.body;
    if inputs.contains("by-reference--reference") { return #{selector: "by-reference", values: #{"reference": inputs["by-reference--reference"]}}; }
    throw "unsupported source selector profile";
}

fn project_response(exchange) {
    let record = exchange.body["data"]["domainData"];
    let projected = #{};
    if record.contains("edition") { projected["edition"] = record["edition"]; }
    if record.contains("publicationStatus") { projected["publicationStatus"] = record["publicationStatus"]; }
    if record.contains("reference") { projected["reference"] = record["reference"]; }
    #{data: #{domainData: projected}}
}

// Identity is checked once, before facts can feed any question.
fn lookup(exchange) {
    let inputs = exchange.properties["bregEvidenceInputs"];
    let record = exchange.body["data"]["domainData"];
    if inputs.contains("by-reference--reference") {
        if record["reference"] == () || type_of(record["reference"]) != type_of(inputs["by-reference--reference"]) || record["reference"] != inputs["by-reference--reference"] { throw "source_protocol_error"; }
    } else { throw "unsupported source selector profile"; }
    if !["published"].contains(record["publicationStatus"]) { return #{lookup: "no-match"}; }
    if record["edition"] == () { return #{lookup: "no-match"}; }
    if record["publicationStatus"] == () { return #{lookup: "no-match"}; }
    if record["reference"] == () { return #{lookup: "no-match"}; }
    #{lookup: "matched", facts: #{"edition": record["edition"], "publication-status": record["publicationStatus"], "reference": record["reference"]}}
}
fn is_unresolved(exchange) {
    exchange.headers["camelhttpresponsecode"] == 404
}
