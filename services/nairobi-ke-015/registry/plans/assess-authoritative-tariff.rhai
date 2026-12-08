fn plan(ctx) {
    let category = ctx.inputs["category"];
    let amount = if category == "general-retail" {
        5000000
    } else if category == "restaurant-hotel" {
        3000000
    } else if category == "supermarket-off" {
        8000000
    } else if category == "temporary-event" {
        1000000
    } else {
        return #{refusal: #{code: "tariff-unavailable", field: "category"}};
    };
    #{effects: [
        #{id: "permit", set: #{
            "applicant-id": ctx.inputs["applicant-id"],
            "payment-recorder-id": "nairobi-ke-015-functions-payment-recorder",
            "seed-authority-id": "liquorpay-demo-seeder",
            "kra-pin": ctx.inputs["kra-pin"],
            "contact-phone": ctx.inputs["contact-phone"],
            "business-name": ctx.inputs["business-name"],
            "ubp-reference": ctx.inputs["ubp-reference"],
            "premise-address": ctx.inputs["premise-address"],
            office: ctx.inputs["office"],
            category: category,
            "operating-hours": ctx.inputs["operating-hours"],
            "fire-clearance-ref": ctx.inputs["fire-clearance-ref"],
            "health-clearance-ref": ctx.inputs["health-clearance-ref"],
            "fee-amount-minor": amount,
            currency: "KES",
            "currency-scale": 2,
            status: "approved-awaiting-payment"
        }},
        #{id: "bill", set: #{
            "permit-id": #{fromEffect: "permit"},
            "applicant-id": ctx.inputs["applicant-id"],
            "payment-recorder-id": "nairobi-ke-015-functions-payment-recorder",
            "seed-authority-id": "liquorpay-demo-seeder",
            office: ctx.inputs["office"],
            "tariff-code": category,
            "amount-minor": amount,
            currency: "KES",
            "currency-scale": 2,
            "bill-status": "due",
            "attempt-count": 0
        }}
    ]}
}
