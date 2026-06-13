INSERT INTO users (id, email, name, role) VALUES
  ('u-admin', 'platform.admin@amadeus.example', 'Platform Admin', 'ADMIN'),
  ('u-proc-head', 'procurement.head@amadeus.example', 'Procurement Head', 'PROCUREMENT_HEAD'),
  ('u-analyst', 'vendor.analyst@amadeus.example', 'Vendor Analyst', 'ANALYST'),
  ('u-viewer', 'leadership.viewer@amadeus.example', 'Leadership Viewer', 'VIEWER')
ON CONFLICT (id) DO NOTHING;

INSERT INTO vendors (id, name, category, tier, schedule, status, specialist, current_score) VALUES
  ('tcs', 'TCS', 'Strategic Technology', 'Strategic', 'DAILY', 'HEALTHY', false, 8.42),
  ('infosys', 'Infosys', 'Digital Services', 'Core', 'DAILY', 'HEALTHY', false, 8.21),
  ('sabrelink', 'SabreLink Labs', 'GDS Integration Specialist', 'Specialist', 'DAILY', 'HEALTHY', true, 8.28),
  ('globex', 'Globex BPO', 'Operations Partner', 'Watchlist', 'DAILY', 'FAILED', false, 6.45)
ON CONFLICT (id) DO NOTHING;

INSERT INTO sources (id, name, url, category, confidence, active) VALUES
  ('src-economic-times', 'Economic Times', 'https://economictimes.indiatimes.com', 'Financial News', 'HIGH', true),
  ('src-nasscom', 'NASSCOM Reports', 'https://nasscom.in', 'Industry Data', 'HIGH', true),
  ('src-moneycontrol', 'Moneycontrol', 'https://moneycontrol.com', 'Financial News', 'HIGH', true),
  ('src-linkedin', 'LinkedIn Workforce', 'https://linkedin.com', 'People Data', 'MEDIUM', true),
  ('src-epfo', 'EPFO Data', 'https://epfindia.gov.in', 'Regulatory', 'HIGH', false),
  ('src-business-standard', 'Business Standard', 'https://business-standard.com', 'Business News', 'MEDIUM', true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO connectors (id, name, type, category, status, owner, source_id, last_error) VALUES
  ('conn-economic-times', 'Economic Times', 'External Source', 'Financial News', 'HEALTHY', 'Source Admin', 'src-economic-times', null),
  ('conn-nasscom', 'NASSCOM Reports', 'External Source', 'Industry Data', 'HEALTHY', 'Source Admin', 'src-nasscom', null),
  ('conn-moneycontrol', 'Moneycontrol', 'External Source', 'Financial News', 'HEALTHY', 'Source Admin', 'src-moneycontrol', null),
  ('conn-linkedin', 'LinkedIn Workforce', 'External Source', 'People Data', 'HEALTHY', 'Source Admin', 'src-linkedin', null),
  ('conn-epfo', 'EPFO Data', 'External Source', 'Regulatory', 'PAUSED', 'Source Admin', 'src-epfo', null),
  ('conn-business-standard', 'Business Standard', 'External Source', 'Business News', 'HEALTHY', 'Source Admin', 'src-business-standard', null),
  ('conn-internal-sla', 'Internal SLA Feed', 'Internal Data', 'Performance', 'HEALTHY', 'Operations PMO', null, null),
  ('conn-internal-invoice', 'Invoice / PO Feed', 'Internal Data', 'Score & Value', 'DEGRADED', 'Finance Controller', null, '2 records missing vendor tags.'),
  ('conn-internal-audit', 'Audit Findings Feed', 'Internal Data', 'Risk', 'FAILED', 'Risk Office', null, 'Schema mismatch: control_area column missing.')
ON CONFLICT (id) DO NOTHING;

INSERT INTO settings (key, value) VALUES
  ('review_thresholds', '{"fastTrackConfidence":70,"lowConfidenceReject":45,"scoreDropAlert":0.8}'::jsonb),
  ('governance', '{"humanGateRequired":true,"auditLocked":true,"specialistApprovalRequired":true}'::jsonb)
ON CONFLICT (key) DO NOTHING;
