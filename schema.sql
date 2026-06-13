CREATE TYPE user_role AS ENUM ('ADMIN', 'PROCUREMENT_HEAD', 'ANALYST', 'VIEWER');
CREATE TYPE schedule_mode AS ENUM ('DAILY', 'WEEKLY', 'MANUAL');
CREATE TYPE health_status AS ENUM ('HEALTHY', 'DEGRADED', 'FAILED', 'PAUSED');
CREATE TYPE confidence_tier AS ENUM ('HIGH', 'MEDIUM', 'LOW');
CREATE TYPE signal_status AS ENUM ('PENDING', 'APPROVED', 'REJECTED');
CREATE TYPE sentiment AS ENUM ('POSITIVE', 'NEGATIVE', 'NEUTRAL');
CREATE TYPE prism_dimension AS ENUM ('P', 'R', 'I', 'S', 'M');
CREATE TYPE internal_input_status AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  role user_role NOT NULL DEFAULT 'VIEWER',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE vendors (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  tier TEXT NOT NULL,
  schedule schedule_mode NOT NULL DEFAULT 'DAILY',
  last_pull_at TIMESTAMPTZ,
  next_pull_at TIMESTAMPTZ,
  status health_status NOT NULL DEFAULT 'HEALTHY',
  specialist BOOLEAN NOT NULL DEFAULT FALSE,
  current_score NUMERIC(4, 2) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE sources (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  category TEXT NOT NULL,
  confidence confidence_tier NOT NULL DEFAULT 'MEDIUM',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE connectors (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  category TEXT NOT NULL,
  status health_status NOT NULL DEFAULT 'HEALTHY',
  owner TEXT NOT NULL,
  last_sync_at TIMESTAMPTZ,
  next_sync_at TIMESTAMPTZ,
  last_error TEXT,
  retry_count INTEGER NOT NULL DEFAULT 0,
  source_id TEXT UNIQUE REFERENCES sources(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE signals (
  id TEXT PRIMARY KEY,
  vendor_id TEXT NOT NULL REFERENCES vendors(id),
  source_id TEXT REFERENCES sources(id),
  source_name TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  signal_type TEXT NOT NULL,
  sentiment sentiment NOT NULL,
  dimension prism_dimension NOT NULL,
  confidence INTEGER NOT NULL CHECK (confidence BETWEEN 0 AND 100),
  impact INTEGER NOT NULL CHECK (impact BETWEEN 1 AND 10),
  status signal_status NOT NULL DEFAULT 'PENDING',
  ai_provider TEXT,
  ai_explanation TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at TIMESTAMPTZ
);

CREATE TABLE signal_reviews (
  id TEXT PRIMARY KEY,
  signal_id TEXT NOT NULL REFERENCES signals(id),
  reviewer_id TEXT NOT NULL REFERENCES users(id),
  decision signal_status NOT NULL,
  adjusted_impact INTEGER CHECK (adjusted_impact BETWEEN 1 AND 10),
  adjusted_dimension prism_dimension,
  edited_summary TEXT,
  rejection_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE internal_inputs (
  id TEXT PRIMARY KEY,
  vendor_id TEXT NOT NULL REFERENCES vendors(id),
  created_by_id TEXT REFERENCES users(id),
  period TEXT NOT NULL,
  feed_type TEXT NOT NULL,
  dimension prism_dimension NOT NULL,
  evidence TEXT NOT NULL,
  metric_name TEXT,
  metric_value TEXT,
  weight INTEGER NOT NULL CHECK (weight BETWEEN 0 AND 100),
  status internal_input_status NOT NULL DEFAULT 'APPROVED',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE prism_scores (
  id TEXT PRIMARY KEY,
  vendor_id TEXT NOT NULL REFERENCES vendors(id),
  dimension prism_dimension NOT NULL,
  value NUMERIC(4, 2) NOT NULL,
  weight NUMERIC(4, 2) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (vendor_id, dimension)
);

CREATE TABLE score_history (
  id TEXT PRIMARY KEY,
  vendor_id TEXT NOT NULL REFERENCES vendors(id),
  score NUMERIC(4, 2) NOT NULL,
  trigger_type TEXT NOT NULL,
  trigger_id TEXT,
  explanation TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE audit_logs (
  id TEXT PRIMARY KEY,
  actor_id TEXT REFERENCES users(id),
  actor_name TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  metadata JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_signals_vendor_status ON signals(vendor_id, status);
CREATE INDEX idx_signals_created_at ON signals(created_at DESC);
CREATE INDEX idx_internal_inputs_vendor ON internal_inputs(vendor_id);
CREATE INDEX idx_score_history_vendor_created ON score_history(vendor_id, created_at DESC);
CREATE INDEX idx_audit_logs_created_at ON audit_logs(created_at DESC);
CREATE INDEX idx_connectors_status ON connectors(status);
