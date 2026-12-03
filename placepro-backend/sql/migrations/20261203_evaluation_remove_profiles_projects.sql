-- Evaluation-only destructive cleanup.
-- sql/run-sql.js executes this file only when both safety flags are set:
-- ALLOW_EVALUATION_SCHEMA_CLEANUP=true
-- EVALUATION_SCHEMA_BACKUP_CONFIRMED=true

BEGIN;

DO $$
BEGIN
  IF current_database() !~* '(evaluation|demo|test|sandbox)' THEN
    RAISE EXCEPTION 'Refusing evaluation cleanup for database %: name does not identify an isolated evaluation database', current_database();
  END IF;
END $$;

-- Existing company definitions may still contain the removed project criterion.
-- Retained criteria keep their original weights; matching normalizes by the sum
-- of the remaining weights, so compatibility remains mathematically correct.
UPDATE company_roles
SET criteria_json = COALESCE((
  SELECT jsonb_agg(criterion ORDER BY position)
  FROM jsonb_array_elements(criteria_json) WITH ORDINALITY entry(criterion, position)
  WHERE COALESCE(criterion->>'type', '') <> 'PROJECT_SCORE'
    AND COALESCE(criterion->>'skillId', '') <> 'PROJECT_SCORE'
), '[]'::jsonb)
WHERE EXISTS (
  SELECT 1 FROM jsonb_array_elements(criteria_json) criterion
  WHERE COALESCE(criterion->>'type', '') = 'PROJECT_SCORE'
     OR COALESCE(criterion->>'skillId', '') = 'PROJECT_SCORE'
);

-- Legacy Admin role values remain valid at the schema level for rollback
-- safety, but no Admin account remains active in this application scope.
UPDATE users SET status='inactive', auth_version=auth_version+1
WHERE role='ADMIN' AND status='active';

-- Remove foreign keys explicitly in dependency order. CASCADE is intentionally
-- not used so unexpected dependencies stop the migration instead of being lost.
ALTER TABLE IF EXISTS project_technologies DROP CONSTRAINT IF EXISTS project_technologies_project_id_fkey;
ALTER TABLE IF EXISTS project_technologies DROP CONSTRAINT IF EXISTS project_technologies_skill_id_fkey;
ALTER TABLE IF EXISTS project_contributions DROP CONSTRAINT IF EXISTS project_contributions_project_id_fkey;
ALTER TABLE IF EXISTS project_contributions DROP CONSTRAINT IF EXISTS project_contributions_student_id_fkey;
ALTER TABLE IF EXISTS project_contributions DROP CONSTRAINT IF EXISTS project_contributions_reviewed_by_fkey;
ALTER TABLE IF EXISTS project_score_snapshots DROP CONSTRAINT IF EXISTS project_score_snapshots_project_id_fkey;
ALTER TABLE IF EXISTS project_score_snapshots DROP CONSTRAINT IF EXISTS project_score_snapshots_project_review_id_fkey;
ALTER TABLE IF EXISTS project_reviews DROP CONSTRAINT IF EXISTS project_reviews_project_id_fkey;
ALTER TABLE IF EXISTS project_reviews DROP CONSTRAINT IF EXISTS project_reviews_reviewer_id_fkey;
ALTER TABLE IF EXISTS projects DROP CONSTRAINT IF EXISTS projects_student_id_fkey;
ALTER TABLE IF EXISTS projects DROP CONSTRAINT IF EXISTS projects_source_profile_id_fkey;
ALTER TABLE IF EXISTS profile_oauth_credentials DROP CONSTRAINT IF EXISTS profile_oauth_credentials_student_profile_id_fkey;
ALTER TABLE IF EXISTS profile_snapshots DROP CONSTRAINT IF EXISTS profile_snapshots_student_profile_id_fkey;
ALTER TABLE IF EXISTS profile_verification_challenges DROP CONSTRAINT IF EXISTS profile_verification_challenges_student_profile_id_fkey;
ALTER TABLE IF EXISTS student_profiles DROP CONSTRAINT IF EXISTS student_profiles_student_id_fkey;
ALTER TABLE IF EXISTS student_profiles DROP CONSTRAINT IF EXISTS student_profiles_verified_by_fkey;
ALTER TABLE IF EXISTS registration_imports DROP CONSTRAINT IF EXISTS registration_imports_created_by_fkey;
ALTER TABLE IF EXISTS registration_imports DROP CONSTRAINT IF EXISTS registration_imports_academic_batch_id_fkey;

DROP TABLE IF EXISTS project_technologies;
DROP TABLE IF EXISTS project_contributions;
DROP TABLE IF EXISTS project_score_snapshots;
DROP TABLE IF EXISTS project_reviews;
DROP TABLE IF EXISTS projects;
DROP TABLE IF EXISTS profile_oauth_credentials;
DROP TABLE IF EXISTS profile_snapshots;
DROP TABLE IF EXISTS profile_verification_challenges;
DROP TABLE IF EXISTS student_profiles;
DROP TABLE IF EXISTS registration_imports;

-- Recalculate the retained readiness policy: overall skill mean, CGPA, and
-- communication score. Project scores are no longer part of this build.
WITH per_skill AS (
  SELECT sr.student_id, st.skill_code, AVG(sr.score_percentage) AS score
  FROM skill_ratings sr
  JOIN skill_taxonomy st ON st.skill_id = sr.skill_id
  WHERE st.deleted_at IS NULL
  GROUP BY sr.student_id, st.skill_code
), summaries AS (
  SELECT student_id,
         ROUND(AVG(score), 1) AS average_score,
         COALESCE(MAX(score) FILTER (WHERE skill_code = 'comm'), 0) AS communication_score
  FROM per_skill
  GROUP BY student_id
)
UPDATE students student
SET average_score = COALESCE((SELECT summary.average_score FROM summaries summary WHERE summary.student_id = student.student_id), 0),
    readiness_status = CASE
      WHEN COALESCE((SELECT summary.average_score FROM summaries summary WHERE summary.student_id = student.student_id), 0) >= 68
       AND student.cgpa >= 6.6
       AND COALESCE((SELECT summary.communication_score FROM summaries summary WHERE summary.student_id = student.student_id), 0) >= 58
      THEN 'PR'::readiness_status
      ELSE 'NPR'::readiness_status
    END;

COMMIT;
