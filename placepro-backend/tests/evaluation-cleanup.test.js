const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const migration = fs.readFileSync(
  path.join(__dirname, "../sql/migrations/20261203_evaluation_remove_profiles_projects.sql"),
  "utf8",
);
const runner = fs.readFileSync(path.join(__dirname, "../sql/run-sql.js"), "utf8");

test("evaluation cleanup is explicit, guarded, and does not cascade", () => {
  const expected = [
    "student_profiles",
    "profile_verification_challenges",
    "profile_oauth_credentials",
    "profile_snapshots",
    "projects",
    "project_technologies",
    "project_contributions",
    "project_reviews",
    "project_score_snapshots",
    "registration_imports",
  ];
  for (const table of expected) assert.match(migration, new RegExp(`DROP TABLE IF EXISTS ${table};`));
  assert.doesNotMatch(migration, /DROP\s+TABLE[^;]*CASCADE/i);
  assert.doesNotMatch(migration, /DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?audit_logs/i);
  assert.match(migration, /UPDATE users SET status='inactive'.*role='ADMIN'/s);
  assert.match(runner, /ALLOW_EVALUATION_SCHEMA_CLEANUP/);
  assert.match(runner, /EVALUATION_SCHEMA_BACKUP_CONFIRMED/);
});
