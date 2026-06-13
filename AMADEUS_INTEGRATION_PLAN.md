# Amadeus Integration Plan

## Required From Amadeus

- SSO method: Azure AD, Okta, SAML, OIDC, or internal gateway
- Vendor master data source and API/data export format
- Procurement data sources: PO, invoice, savings, contract compliance
- Operational data sources: SLA, incidents, CSAT, project delivery
- Risk data sources: audits, financial review notes, concentration spend
- Integration data sources: API uptime, stack compatibility, integration health
- Security requirements: network, secrets, logging, retention, access controls
- Approved cloud/runtime environment

## Integration Phases

### Phase 1: Read-Only Data Imports

- Import vendor master records
- Import historical PRISM-relevant internal data
- Keep human approval before score changes

### Phase 2: Scheduled Feeds

- Add recurring ingestion jobs
- Add error handling and retry queues
- Add source-level data quality monitoring

### Phase 3: Enterprise Auth And Audit

- Replace demo role headers with SSO token verification
- Add role mapping for Procurement Head, Analyst, Admin, Viewer
- Forward security/audit logs to Amadeus monitoring

### Phase 4: AI Governance

- Replace rules engine with approved AI provider
- Add prompt/version tracking
- Store AI explanations and confidence scores
- Keep human approval gate for score-changing signals

## Error Strategy

Errors should not require a rebuild. Production GSIL should include:

- structured logs
- audit events
- retryable ingestion jobs
- failed-feed dashboards
- validation errors surfaced in UI
- monitoring alerts
- database backups

Most issues will be fixed by changing configuration, mapping, connector code, or validation logic rather than rebuilding the product from scratch.
