# RFP scope

The examples cover selected vertical slices. All operational, legal and geographic data shown in the demonstration are synthetic.

## Nairobi City County · LiquorPay

Tender `NCC/ADCLB/T/002/2024-2025`, including Addendum 1.

| Clause             | Scope        | Demonstration                                                               |
| ------------------ | ------------ | --------------------------------------------------------------------------- |
| F1, F2             | Implemented  | Applicant-owned application and status.                                     |
| F3, F15            | Implemented  | Category tariff, linked bill, exact KES payment and receipt.                |
| F4, I2             | Implemented  | Hosted P2G simulator, authoritative status read and bounded retry.          |
| F5, F6, F17, F25   | Implemented  | Sub-county queue, live source context, checklist, decision and SLA display. |
| F7, F8, Addendum 1 | Implemented  | Issued permit, inline QR and live signed status verification.               |
| F13, F14           | Implemented  | Synthetic establishments and UBP references on the permit record.           |
| F20, F22           | Implemented  | Separate compliance revocation and minimized public reason.                 |
| F24                | Implemented  | Scoped applicant, officer, payment recorder and compliance authorities.     |
| F33, I3            | Implemented  | Local Session and eSignet stand-in.                                         |
| F35                | Implemented  | Declared service functions over the product APIs.                           |
| I1                 | Seam         | Live ICRMS ERP synchronization.                                             |
| I5                 | Seam         | Monthly backup export to Smart Nairobi.                                     |
| F21, F23           | Seam         | Registry Messaging for SMS and email notifications.                         |
| F26–F30            | Out of scope | GIS heatmaps and predictive risk analysis.                                  |
| F36, F37           | Out of scope | Citizen complaints and helpdesk.                                            |
| Section 10         | Out of scope | Operational hosting and in-person training.                                 |

## Pakistan · Regulatory Registry

Tender `PK-BOI-542104-GO-RFP`, World Bank DEEP.

| Clause          | Scope        | Demonstration                                                     |
| --------------- | ------------ | ----------------------------------------------------------------- |
| F3              | Implemented  | Revisioned requirement register and published projection.         |
| F4, F5          | Implemented  | Legal basis and mandatory Gazette citation on amendment.          |
| F8, F38         | Implemented  | CSV and JSON catalog exports.                                     |
| F9, F10         | Implemented  | Stage queues and SLA badges.                                      |
| Section 1.2.2.2 | Implemented  | Technical review followed by independent BOI/AKTU validation.     |
| F26, F27        | Implemented  | Search and detail views across permitted jurisdictions.           |
| F37             | Implemented  | Signed publication proof with verified edition.                   |
| I1              | Implemented  | Synthetic institutional identity and jurisdiction-scoped Session. |
| I3              | Seam         | Official Gazette push feed.                                       |
| I4              | Seam         | National PKI and managed signing with an HSM.                     |
| F16, I2         | Seam         | Escalation notifications through Registry Messaging.              |
| F23             | Out of scope | BPMN process modelling.                                           |
| F28             | Out of scope | Urdu RTL and content management.                                  |
| F32–F36         | Out of scope | AI cost and sentiment scoring.                                    |
| F40             | Out of scope | FormSG survey builder.                                            |
| Section 10      | Out of scope | Technical assistance workshops.                                   |
