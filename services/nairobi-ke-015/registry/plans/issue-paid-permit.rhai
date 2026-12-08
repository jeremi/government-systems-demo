fn plan(ctx) {
    let starts = today();
    #{effects: [
        #{id: "issued-permit", set: #{
            status: "issued",
            "payment-receipt-ref": ctx.inputs["payment-receipt-ref"],
            "valid-from": starts,
            "valid-until": add_months(starts, 12)
        }},
        #{id: "paid-bill", set: #{
            "bill-status": "paid",
            "provider-reference": ctx.inputs["payment-receipt-ref"],
            "paid-at": ctx.inputs["paid-at"]
        }}
    ]}
}
