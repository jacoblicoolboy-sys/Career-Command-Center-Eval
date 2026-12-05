-- 个人资料库：每个主账号一行；结构化资料整体 AES-256-GCM 加密后写入 payload_ciphertext。
-- 附件元数据随加密 JSON 保存，文件本体位于私有对象存储，不写入数据库。
CREATE TABLE IF NOT EXISTS personal_library_user (
  user_id VARCHAR(64) PRIMARY KEY,
  password_hash VARCHAR(120) NOT NULL,
  payload_ciphertext MEDIUMTEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
