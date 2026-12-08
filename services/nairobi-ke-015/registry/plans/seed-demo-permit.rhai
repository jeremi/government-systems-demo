fn plan(ctx) {
    let variant = ctx.inputs.variant;
    let status = if variant == "revoked" { "revoked" } else if variant == "issued" { "issued" } else { "approved-awaiting-payment" };
    let bill_status = if variant == "due" { "due" } else { "paid" };
    let name = if variant == "issued" { "Kilimani Craft Lounge" } else if variant == "due" { "Waiyaki Wines & Mart" } else { "Westlands Terrace" };
    let ubp = if variant == "issued" { "UBP-NBO-10284" } else if variant == "due" { "UBP-NBO-44190" } else { "UBP-NBO-27165" };
    let category = if variant == "due" { "supermarket-off" } else { "restaurant-hotel" };
    let amount = if variant == "due" { 8000000 } else { 3000000 };
    let permit_fields = #{
        "applicant-id": ctx.inputs["applicant-id"],
        "payment-recorder-id": "nairobi-ke-015-functions-payment-recorder",
        "seed-authority-id": "liquorpay-demo-seeder",
        "kra-pin": "A000000001X",
        "contact-phone": "+254700000001",
        "business-name": name,
        "ubp-reference": ubp,
        "premise-address": "Synthetic premises, Westlands",
        office: "westlands",
        category: category,
        "operating-hours": "10:00-23:00",
        "fire-clearance-ref": "FIRE-SYNTHETIC-2026",
        "health-clearance-ref": "HEALTH-SYNTHETIC-2026",
        "fee-amount-minor": amount,
        currency: "KES",
        "currency-scale": 2,
        status: status
    };
    let bill_fields = #{
        "permit-id": #{fromEffect: "permit"},
        "applicant-id": ctx.inputs["applicant-id"],
        "payment-recorder-id": "nairobi-ke-015-functions-payment-recorder",
        "seed-authority-id": "liquorpay-demo-seeder",
        office: "westlands",
        "tariff-code": category,
        "amount-minor": amount,
        currency: "KES",
        "currency-scale": 2,
        "bill-status": bill_status,
        "attempt-count": 0
    };
    if variant != "due" {
        permit_fields["payment-receipt-ref"] = if variant == "issued" { "SIM-ISSUED01" } else { "SIM-REVOKED01" };
        permit_fields["valid-from"] = "2026-12-08";
        permit_fields["valid-until"] = "2027-12-08";
        bill_fields["provider-reference"] = permit_fields["payment-receipt-ref"];
        bill_fields["paid-at"] = "2026-12-08T08:00:00Z";
    }
    if variant == "revoked" {
        permit_fields["revocation-category"] = "licensing-breach";
        permit_fields["revocation-reason"] = "Synthetic compliance revocation for the public verification journey.";
    }
    #{effects: [
        #{id: "permit", set: permit_fields},
        #{id: "bill", set: bill_fields}
    ]}
}
