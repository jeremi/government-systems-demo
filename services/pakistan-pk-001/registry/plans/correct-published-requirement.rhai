fn plan(ctx) {
    let gazette_reference = ctx.inputs["gazette-reference"];
    gazette_reference.trim();
    if gazette_reference == "" {
        return #{
            refusal: #{
                code: "gazette-reference-required",
                field: "gazette-reference"
            }
        };
    }

    let current_edition = ctx.inputs["current-edition"];
    if current_edition >= 9223372036854775807 {
        return #{
            refusal: #{
                code: "edition-sequence-invalid",
                field: "edition"
            }
        };
    }
    let next_edition = current_edition + 1;
    if ctx.inputs.edition != next_edition {
        return #{
            refusal: #{
                code: "edition-sequence-invalid",
                field: "edition"
            }
        };
    }

    #{
        effects: [
            #{
                id: "corrected-requirement",
                set: #{
                    summary: ctx.inputs.summary,
                    edition: next_edition,
                    "effective-date": ctx.inputs["effective-date"],
                    "legal-basis": ctx.inputs["legal-basis"],
                    "gazette-reference": gazette_reference,
                    "compliance-fee-pkr": ctx.inputs["compliance-fee-pkr"],
                    "statutory-sla-days": ctx.inputs["statutory-sla-days"],
                    "last-change-reason": ctx.inputs["last-change-reason"]
                }
            }
        ]
    }
}
