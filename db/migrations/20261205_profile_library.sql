-- 个人资料库：访问密码、短时解锁会话、加密资料、私有附件元数据。
-- 所有表均使用 CREATE TABLE IF NOT EXISTS，便于现有单行 JSON 模块共存的部署。
CREATE TABLE IF NOT EXISTS profile_library_access (
  owner_id VARCHAR(191) NOT NULL PRIMARY KEY,
  password_hash VARCHAR(255) NOT NULL,
  failed_attempts INT NOT NULL DEFAULT 0,
  locked_until DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS profile_library_sessions (
  session_hash CHAR(64) NOT NULL PRIMARY KEY,
  owner_id VARCHAR(191) NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  revoked_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_profile_sessions_owner (owner_id),
  INDEX idx_profile_sessions_expiry (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS profile_library_items (
  id VARCHAR(64) NOT NULL PRIMARY KEY,
  owner_id VARCHAR(191) NOT NULL,
  type VARCHAR(24) NOT NULL,
  data_encrypted TEXT NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  INDEX idx_profile_items_owner_type (owner_id, type),
  INDEX idx_profile_items_updated (owner_id, updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS profile_library_attachments (
  id VARCHAR(64) NOT NULL PRIMARY KEY,
  owner_id VARCHAR(191) NOT NULL,
  item_id VARCHAR(64) NOT NULL,
  storage_key VARCHAR(512) NOT NULL,
  file_name VARCHAR(255) NOT NULL,
  content_type VARCHAR(120) NOT NULL,
  size INT NOT NULL,
  kind VARCHAR(16) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_profile_attachments_owner_item (owner_id, item_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
