# Coupa And LittleBig Connection Demo Integrations

The current GSIL shell includes demo connectors for Coupa and LittleBig Connection. These are not live integrations yet; they simulate how enterprise data would enter GSIL once Amadeus provides access.

## Coupa Demo Connector

Connector ID:

```text
coupa
```

Demo sync endpoint:

```text
POST /api/connectors/coupa/sync
```

Simulated data:

- purchase order savings variance
- invoice exception rate
- contract/commercial signals
- supplier risk indicators

PRISM impact:

- `S - Score & Value`
- `R - Risk Profile`
- `P - Performance`

## LittleBig Connection Demo Connector

Connector ID:

```text
littlebig
```

Demo sync endpoint:

```text
POST /api/connectors/littlebig/sync
```

Simulated data:

- expert/profile availability
- mission delivery activity
- project staffing delays
- specialist capability indicators

PRISM impact:

- `M - Market Fit`
- `P - Performance`
- `I - Integration`

## Demo Flow

```text
Connectors tab
  -> Sync demo data
  -> GSIL creates pending signals
  -> Monitoring AI explanation panel updates
  -> Approval Gate shows generated signals
  -> Human approves/rejects before PRISM score changes
```

## Production Replacement

In production, the demo sync functions should be replaced by:

- Coupa REST API or Coupa flat-file exports
- LittleBig Connection enterprise API, export, or SFTP feed
- secure credential vault
- retry queue
- schema validation
- connector-specific error handling
- audit events for every imported record
