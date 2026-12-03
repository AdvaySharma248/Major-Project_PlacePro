const { pool, withTransaction } = require("../src/config/db");
const { normalizeBatchIdentity, trainerIds } = require("../src/utils/trainer-batch-access");

const apply = process.env.APPLY_BATCH_RELATIONSHIP_RECOVERY === "true";
let requestedAssignments = [];
try {
  requestedAssignments = JSON.parse(process.env.RECOVERY_ASSIGNMENTS || "[]");
} catch {
  throw new Error("RECOVERY_ASSIGNMENTS must be a JSON array");
}
if (!Array.isArray(requestedAssignments)) throw new Error("RECOVERY_ASSIGNMENTS must be a JSON array");

(async () => {
  try {
    const database = (await pool.query("SELECT current_database() AS name")).rows[0].name;
    if (!/(evaluation|demo|test|sandbox)/i.test(database)) {
      throw new Error(`Refusing relationship recovery for database '${database}'`);
    }
    const summary = await withTransaction(async (client) => {
      const batchRows = await client.query(
        "SELECT academic_batch_id,name,sections,trainer_ids,status FROM academic_batches ORDER BY academic_batch_id FOR UPDATE",
      );
      const studentRows = await client.query(
        "SELECT student_id,academic_batch_id,batch,section FROM students ORDER BY student_id FOR UPDATE",
      );
      const trainers = await client.query(
        "SELECT user_id,email,full_name,status FROM users WHERE role='TRAINER' ORDER BY user_id",
      );
      const batches = batchRows.rows;
      const students = studentRows.rows;
      const byId = new Map(batches.map((batch) => [String(batch.academic_batch_id), batch]));
      const byIdentity = new Map();
      for (const batch of batches) {
        const key = normalizeBatchIdentity(batch.name);
        byIdentity.set(key, [...(byIdentity.get(key) || []), batch]);
      }

      const recoveredStudents = [];
      const unresolvedStudents = [];
      for (const student of students) {
        if (student.academic_batch_id && byId.has(String(student.academic_batch_id))) continue;
        const matches = byIdentity.get(normalizeBatchIdentity(student.batch)) || [];
        if (matches.length !== 1) {
          unresolvedStudents.push({ studentId: String(student.student_id), batch: student.batch, candidateCount: matches.length });
          continue;
        }
        recoveredStudents.push({ studentId: String(student.student_id), batchId: String(matches[0].academic_batch_id) });
        if (apply) {
          await client.query(
            "UPDATE students SET academic_batch_id=$1,batch=$2 WHERE student_id=$3",
            [matches[0].academic_batch_id, matches[0].name, student.student_id],
          );
        }
      }

      const recoveredSections = [];
      for (const batch of batches) {
        const configured = Array.isArray(batch.sections) ? batch.sections : [];
        const observed = [...new Set(students
          .filter((student) => String(student.academic_batch_id) === String(batch.academic_batch_id) && student.section)
          .map((student) => String(student.section).trim())
          .filter(Boolean))];
        const missing = observed.filter((section) => !configured.includes(section));
        if (!missing.length) continue;
        recoveredSections.push({ batchId: String(batch.academic_batch_id), sections: missing });
        if (apply) {
          await client.query("UPDATE academic_batches SET sections=$1::jsonb WHERE academic_batch_id=$2",
            [JSON.stringify([...configured, ...missing]), batch.academic_batch_id]);
        }
      }

      const evidence = await client.query(
        `SELECT DISTINCT evidence.trainer_id::text,evidence.academic_batch_id::text
         FROM (
           SELECT uploaded_by AS trainer_id,academic_batch_id FROM import_batches
           WHERE uploaded_by IS NOT NULL AND academic_batch_id IS NOT NULL
           UNION
           SELECT er.trainer_id,ib.academic_batch_id FROM evaluation_records er
           JOIN import_batches ib ON ib.batch_id=er.batch_id
           WHERE er.trainer_id IS NOT NULL AND ib.academic_batch_id IS NOT NULL
         ) evidence JOIN users u ON u.user_id=evidence.trainer_id AND u.role='TRAINER' AND u.status='active'`,
      );
      const assignments = evidence.rows.map((row) => ({
        trainerId: row.trainer_id, batchId: row.academic_batch_id, source: "assessment-history",
      }));
      const unresolvedAssignments = [];
      for (const item of requestedAssignments) {
        const trainerMatches = trainers.rows.filter((trainer) =>
          String(trainer.email).toLowerCase() === String(item.trainerEmail || "").trim().toLowerCase() && trainer.status === "active");
        const batchMatches = batches.filter((batch) =>
          normalizeBatchIdentity(batch.name) === normalizeBatchIdentity(item.batchName));
        if (trainerMatches.length !== 1 || batchMatches.length !== 1) {
          unresolvedAssignments.push({ trainerEmail: item.trainerEmail, batchName: item.batchName,
            trainerMatches: trainerMatches.length, batchMatches: batchMatches.length });
          continue;
        }
        assignments.push({ trainerId: String(trainerMatches[0].user_id),
          batchId: String(batchMatches[0].academic_batch_id), source: "explicit-recovery-map" });
      }

      const recoveredAssignments = [];
      for (const assignment of assignments) {
        const batch = byId.get(assignment.batchId);
        if (!batch || trainerIds(batch.trainer_ids).includes(assignment.trainerId)) continue;
        recoveredAssignments.push(assignment);
        if (apply) {
          await client.query(
            `UPDATE academic_batches SET trainer_ids=COALESCE(trainer_ids,'[]'::jsonb) || jsonb_build_array($1::text)
             WHERE academic_batch_id=$2 AND NOT COALESCE(trainer_ids,'[]'::jsonb) @> jsonb_build_array($1::text)`,
            [assignment.trainerId, assignment.batchId],
          );
        }
      }

      if (apply && (recoveredStudents.length || recoveredSections.length || recoveredAssignments.length)) {
        await client.query(
          `INSERT INTO audit_logs (actor_name,module,action,status,metadata)
           VALUES ('Controlled recovery','Batches','Recovered validated batch relationships','success',$1::jsonb)`,
          [JSON.stringify({ recoveredStudents: recoveredStudents.length, recoveredSections, recoveredAssignments })],
        );
      }
      return {
        database, mode: apply ? "applied" : "dry-run", studentsBefore: students.length,
        recoveredStudents, recoveredSections, recoveredAssignments, unresolvedStudents, unresolvedAssignments,
      };
    });
    console.log(JSON.stringify(summary, null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
