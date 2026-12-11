-- Run once on your MySQL database (needed only for the Vendors / Brokers module)
CREATE TABLE IF NOT EXISTS vendor_relationships (
  id VARCHAR(36) NOT NULL PRIMARY KEY,
  transporter_company_id VARCHAR(36) NOT NULL,
  vendor_company_id VARCHAR(36) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  notes VARCHAR(500) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_vendor_pair (transporter_company_id, vendor_company_id)
);
