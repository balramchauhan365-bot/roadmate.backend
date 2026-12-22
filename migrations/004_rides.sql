CREATE TABLE IF NOT EXISTS rides (
  id VARCHAR(36) PRIMARY KEY,
  company_id VARCHAR(36) NOT NULL,
  driver_id VARCHAR(36) NOT NULL,
  vehicle_id VARCHAR(36) NOT NULL,
  route VARCHAR(1000) NOT NULL,
  departure_at DATETIME NOT NULL,
  available_kg INT NOT NULL,
  price_per_ton DECIMAL(12,2) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'OPEN',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_rides_status (status, departure_at)
);
CREATE TABLE IF NOT EXISTS ride_bookings (
  id VARCHAR(36) PRIMARY KEY,
  ride_id VARCHAR(36) NOT NULL,
  booker_user_id VARCHAR(36) NOT NULL,
  pickup_city VARCHAR(100) NOT NULL,
  drop_city VARCHAR(100) NOT NULL,
  weight_kg INT NOT NULL,
  goods_type VARCHAR(100) NOT NULL,
  amount DECIMAL(12,2) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'REQUESTED',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_rb_ride (ride_id), KEY idx_rb_user (booker_user_id)
);
