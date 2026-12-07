-- Apply once under change control, after backing up users and audit data.
-- Select the intended schema in the database client; test in a staging clone first.
ALTER TABLE users
  MODIFY role ENUM('admin','produksi','qc','pa','viewer','fgw','rmw') NOT NULL DEFAULT 'viewer',
  ADD COLUMN job_level ENUM('staff','spv','manager') NULL DEFAULT NULL;
CREATE TABLE IF NOT EXISTS division_reviews (
  batch VARCHAR(5) NOT NULL, tahun SMALLINT UNSIGNED NOT NULL, tower CHAR(1) NOT NULL,
  unit_id VARCHAR(48) NOT NULL, status ENUM('draft','submitted','returned','verified') NOT NULL DEFAULT 'draft',
  version INT UNSIGNED NOT NULL DEFAULT 0, digest CHAR(64) NULL, submitted_by INT NULL,
  reviewer VARCHAR(50) NULL, reviewed_at DATETIME NULL, reason VARCHAR(255) NULL,
  PRIMARY KEY(batch,tahun,tower,unit_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
