CREATE TABLE IF NOT EXISTS profile_security (
  user_id VARCHAR(100) PRIMARY KEY,
  password_hash VARCHAR(100) NOT NULL,
  failed_attempts INT NOT NULL DEFAULT 0,
  locked_until TIMESTAMP NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS profile_items (
  id VARCHAR(36) PRIMARY KEY,
  user_id VARCHAR(100) NOT NULL,
  type VARCHAR(32) NOT NULL,
  payload_ciphertext MEDIUMTEXT NOT NULL,
  payload_iv VARCHAR(32) NOT NULL,
  payload_tag VARCHAR(64) NOT NULL,
  request_id VARCHAR(100) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY profile_item_request (user_id, request_id),
  KEY profile_item_owner_type (user_id, type)
);

CREATE TABLE IF NOT EXISTS profile_attachments (
  id VARCHAR(36) PRIMARY KEY,
  user_id VARCHAR(100) NOT NULL,
  item_id VARCHAR(36) NOT NULL,
  storage_key VARCHAR(512) NOT NULL,
  name_ciphertext TEXT NOT NULL,
  name_iv VARCHAR(32) NOT NULL,
  name_tag VARCHAR(64) NOT NULL,
  content_type VARCHAR(100) NOT NULL,
  size INT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY profile_attachment_key (storage_key),
  KEY profile_attachment_item (user_id, item_id),
  CONSTRAINT profile_attachment_item_fk FOREIGN KEY (item_id) REFERENCES profile_items(id) ON DELETE CASCADE
);
