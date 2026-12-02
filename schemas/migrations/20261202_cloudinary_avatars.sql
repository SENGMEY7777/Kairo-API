-- Store Cloudinary's public ID alongside the delivered URL so old avatars
-- can be deleted from Cloudinary when a user replaces or removes them.
SET @avatar_public_id_sql = (
    SELECT CASE
        WHEN EXISTS (
            SELECT 1
            FROM information_schema.columns
            WHERE table_schema = DATABASE()
              AND table_name = 'users'
              AND column_name = 'avatar_public_id'
        ) THEN 'SELECT 1'
        WHEN EXISTS (
            SELECT 1
            FROM information_schema.tables
            WHERE table_schema = DATABASE()
              AND table_name = 'users'
        ) THEN 'ALTER TABLE users ADD COLUMN avatar_public_id VARCHAR(255) NULL AFTER avatar_url'
        ELSE 'SELECT 1'
    END
);
PREPARE avatar_public_id_stmt FROM @avatar_public_id_sql;
EXECUTE avatar_public_id_stmt;
DEALLOCATE PREPARE avatar_public_id_stmt;
