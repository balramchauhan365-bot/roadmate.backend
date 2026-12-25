-- Requirements posted by a User; a driver or transporter accepts them.
CREATE TABLE IF NOT EXISTS requirements (
  id VARCHAR(36) PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL,
  from_city VARCHAR(100) NOT NULL,
  to_city VARCHAR(100) NOT NULL,
  goods_type VARCHAR(100) NOT NULL,
  weight_kg INT NOT NULL,
  needed_on VARCHAR(50) NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'OPEN',
  accepted_by_user_id VARCHAR(36) NULL,
  accepted_at TIMESTAMP NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_req_status (status, created_at),
  KEY idx_req_user (user_id)
);
