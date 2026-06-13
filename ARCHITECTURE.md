# GSIL Production MVP Architecture

## Current Production MVP

This codebase is a production-shaped MVP. It is intentionally modular so demo components can be replaced by enterprise components without rebuilding the whole product.

```text
Browser UI
  -> Node API
    -> Auth/RBAC service
    -> Vendor/source/signal/internal APIs
    -> PRISM score engine
    -> AI relevance service
    -> Ingestion service
    -> Audit service
    -> File-backed datastore
```

## Replaceable Boundaries

| Current module | Production replacement |
| --- | --- |
| `src/store/fileStore.js` | Postgres, Azure SQL, Amadeus-approved DB |
| `src/services/auth.js` | Azure AD, Okta, Amadeus SSO |
| `src/services/aiRelevance.js` | OpenAI, Groq, Azure OpenAI, Amadeus AI Gateway |
| `src/services/ingestion.js` | RSS, licensed news APIs, vendor risk feeds, internal data lake |
| `src/services/internalGate.js` | SLA, CSAT, incident, invoice, PO, audit APIs |

## Core Product Loop

```text
Source library
  -> scheduled ingestion
  -> AI relevance classification
  -> human approval gate
  -> PRISM score update
  -> audit trail
  -> QBR / digest outputs
```

## Why This Is Not A Throwaway

The demo UI and current JSON storage are not the final enterprise implementation, but the boundaries are production-aligned. The system can move from file storage to a database, and from rules-based AI to an LLM provider, while keeping the API and user workflows stable.
