-- Master data (vehicle types, goods categories, units, regions) and feature flags / config.
CREATE TABLE IF NOT EXISTS masters (
  id VARCHAR(36) PRIMARY KEY,
  master_type VARCHAR(40) NOT NULL,
  code VARCHAR(60) NOT NULL,
  label VARCHAR(120) NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_masters (master_type, code)
);
CREATE TABLE IF NOT EXISTS app_settings (
  setting_key VARCHAR(80) PRIMARY KEY,
  setting_value VARCHAR(500) NOT NULL,
  description VARCHAR(255) NULL,
  is_public TINYINT(1) NOT NULL DEFAULT 1,
  updated_by VARCHAR(36) NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS notification_templates (
  template_key VARCHAR(60) PRIMARY KEY,
  title VARCHAR(200) NOT NULL,
  body VARCHAR(500) NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);
INSERT IGNORE INTO masters (id, master_type, code, label, sort_order) VALUES
 (UUID(),'VEHICLE_TYPE','TRUCK','Truck',1),(UUID(),'VEHICLE_TYPE','TRAILER','Trailer',2),(UUID(),'VEHICLE_TYPE','DUMPER','Dumper',3),(UUID(),'VEHICLE_TYPE','TANKER','Tanker',4),(UUID(),'VEHICLE_TYPE','CONTAINER','Container',5),
 (UUID(),'GOODS_CATEGORY','GENERAL','General goods',1),(UUID(),'GOODS_CATEGORY','FMCG','FMCG',2),(UUID(),'GOODS_CATEGORY','STEEL','Steel',3),(UUID(),'GOODS_CATEGORY','MARBLE','Marble / Stone',4),(UUID(),'GOODS_CATEGORY','AGRI','Agriculture',5),(UUID(),'GOODS_CATEGORY','CHEMICAL','Chemicals',6),(UUID(),'GOODS_CATEGORY','MACHINERY','Machinery',7),
 (UUID(),'CAPACITY_UNIT','TON','Ton',1),(UUID(),'CAPACITY_UNIT','KG','Kilogram',2),(UUID(),'CAPACITY_UNIT','CUBIC_METER','Cubic metre',3),
 (UUID(),'REGION','RJ','Rajasthan',1),(UUID(),'REGION','DL','Delhi NCR',2),(UUID(),'REGION','GJ','Gujarat',3),(UUID(),'REGION','MH','Maharashtra',4),(UUID(),'REGION','UP','Uttar Pradesh',5),(UUID(),'REGION','HR','Haryana',6),(UUID(),'REGION','PB','Punjab',7),(UUID(),'REGION','MP','Madhya Pradesh',8);
INSERT IGNORE INTO app_settings (setting_key, setting_value, description, is_public) VALUES
 ('require_verification','true','Only verified drivers and vehicles can be assigned',1),
 ('driver_direct_accept','true','Driver can accept offers directly; if false every driver request needs transporter approval',1),
 ('show_rate_to_drivers','true','Show fare/rate to drivers',1),
 ('matching_default_radius_km','50','Default source/destination matching radius',1),
 ('gps_tracking_enabled','false','Phase 2 feature flag: live GPS tracking',1),
 ('payments_enabled','false','Phase 2 feature flag: online payments',1),
 ('expiry_alert_days','30','Days before document/licence/insurance expiry to raise an alert',1);
INSERT IGNORE INTO notification_templates (template_key, title, body) VALUES
 ('FREIGHT_MATCH','New matching freight','{{route}} needs a {{vehicle_type}}. Open Loads to request it.'),
 ('ASSIGNMENT_OFFERED','New load offer','You have an offer for {{freight}} ({{route}}).'),
 ('ASSIGNMENT_STATUS','Assignment {{status}}','Assignment for {{freight}} is now {{status}}.'),
 ('TRIP_STATUS','Trip {{status}}','Trip for {{freight}} is now {{status}}.'),
 ('POD_UPLOADED','Proof of delivery uploaded','POD was uploaded for {{freight}}.'),
 ('VERIFICATION','Verification {{status}}','Your {{entity}} verification is {{status}}.');
