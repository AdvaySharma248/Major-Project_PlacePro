const { Router } = require("express");
const { pool } = require("../../../config/db");
const { buildStudentResponseObject } = require("../../../utils/student-metrics");
const { requireAuth } = require("../../../middleware/auth.middleware");
const { trainerAssignmentSql } = require("../../../utils/trainer-batch-access");

const router = Router();
const trainerAssigned = trainerAssignmentSql("ab", 1);

router.get("/dashboard", requireAuth, async (req, res, next) => {
  try {
    if (req.user.role === "student") {
      const { rows } = await pool.query(
        `SELECT * FROM students WHERE user_id=$1 OR lower(email)=lower($2) LIMIT 1`,
        [req.user.id, req.user.email],
      );
      if (!rows.length) return res.status(404).json({ error: { code: "NOT_FOUND", message: "Student profile not found" } });
      const student = await buildStudentResponseObject(pool, rows[0]);
      const [count, skills, trend, recent] = await Promise.all([
        pool.query(`SELECT COUNT(DISTINCT er.batch_id)::int AS count FROM evaluation_records er
          JOIN import_batches ib ON ib.batch_id=er.batch_id
          WHERE er.student_id=$1 AND ib.import_status='CONFIRMED' AND ib.event_type='EXAM'`, [rows[0].student_id]),
        pool.query(`SELECT st.skill_code AS id,st.skill_name AS label,ROUND(AVG(sr.score_percentage),1)::float AS score
          FROM skill_ratings sr JOIN skill_taxonomy st ON st.skill_id=sr.skill_id
          WHERE sr.student_id=$1 AND st.deleted_at IS NULL AND st.parameter_type='numeric'
          GROUP BY st.skill_id,st.skill_code,st.skill_name ORDER BY st.skill_id LIMIT 8`, [rows[0].student_id]),
        pool.query(`SELECT ib.batch_id::text AS id,ib.event_title AS label,ib.event_date AS date,
          ROUND(er.overall_score_pct,1)::float AS score
          FROM evaluation_records er JOIN import_batches ib ON ib.batch_id=er.batch_id
          WHERE er.student_id=$1 AND ib.import_status='CONFIRMED' AND ib.event_type='EXAM'
          ORDER BY ib.event_date,ib.batch_id`, [rows[0].student_id]),
        pool.query(`SELECT ib.batch_id::text AS id,ib.event_title AS name,ib.event_date AS date,
          er.marks_obtained::float AS marks,er.max_marks::float AS max_marks,
          ROUND(er.overall_score_pct,1)::float AS percentage
          FROM evaluation_records er JOIN import_batches ib ON ib.batch_id=er.batch_id
          WHERE er.student_id=$1 AND ib.import_status='CONFIRMED' AND ib.event_type='EXAM'
          ORDER BY ib.event_date DESC,ib.batch_id DESC LIMIT 5`, [rows[0].student_id]),
      ]);
      return res.json({
        role: "student", student, assessmentCount: count.rows[0]?.count || 0,
        skillPerformance: skills.rows,
        performanceTrend: trend.rows.map((row) => ({ ...row, date: new Date(row.date).toISOString().slice(0, 10) })),
        recentAssessments: recent.rows.map((row) => ({ ...row, date: new Date(row.date).toISOString().slice(0, 10), maxMarks: row.max_marks })),
      });
    }

    const [stats, assessments, skills, trend, sections, topStudents, recentAssessments] = await Promise.all([
      pool.query(
      `SELECT COUNT(DISTINCT s.student_id)::int AS total_students,
       COUNT(DISTINCT s.student_id) FILTER (WHERE s.readiness_status='PR')::int AS pr_count,
       COUNT(DISTINCT s.student_id) FILTER (WHERE s.readiness_status='NPR')::int AS npr_count
       FROM academic_batches ab
       LEFT JOIN students s ON s.academic_batch_id=ab.academic_batch_id OR s.batch=ab.name
       WHERE ab.status='active' AND ${trainerAssigned}`,
      [String(req.user.id)],
      ),
      pool.query(
      `SELECT COUNT(DISTINCT ib.batch_id)::int AS count FROM import_batches ib
       JOIN academic_batches ab ON ab.academic_batch_id=ib.academic_batch_id
       WHERE ib.import_status='CONFIRMED' AND ib.event_type='EXAM' AND ${trainerAssigned}`,
      [String(req.user.id)],
      ),
      pool.query(
        `WITH assigned_students AS (
           SELECT DISTINCT s.student_id FROM students s JOIN academic_batches ab
             ON ab.academic_batch_id=s.academic_batch_id OR ab.name=s.batch
           WHERE ab.status='active' AND ${trainerAssigned}
         ), per_student AS (
           SELECT sr.student_id,st.skill_id,st.skill_code,st.skill_name,AVG(sr.score_percentage) AS score
           FROM skill_ratings sr JOIN assigned_students assigned ON assigned.student_id=sr.student_id
           JOIN skill_taxonomy st ON st.skill_id=sr.skill_id
           WHERE st.deleted_at IS NULL AND st.parameter_type='numeric'
           GROUP BY sr.student_id,st.skill_id,st.skill_code,st.skill_name
         )
         SELECT skill_code AS id,skill_name AS label,ROUND(AVG(score),1)::float AS score,COUNT(*)::int AS students
         FROM per_student GROUP BY skill_id,skill_code,skill_name
         ORDER BY COUNT(*) DESC,skill_id LIMIT 6`,
        [String(req.user.id)],
      ),
      pool.query(
        `SELECT ib.event_date AS date,ROUND(AVG(er.overall_score_pct),1)::float AS score,
         COUNT(DISTINCT er.student_id)::int AS students
         FROM import_batches ib JOIN academic_batches ab ON ab.academic_batch_id=ib.academic_batch_id
         JOIN evaluation_records er ON er.batch_id=ib.batch_id
         WHERE ib.import_status='CONFIRMED' AND ib.event_type='EXAM' AND ${trainerAssigned}
         GROUP BY ib.event_date ORDER BY ib.event_date`,
        [String(req.user.id)],
      ),
      pool.query(
        `SELECT ab.academic_batch_id::text AS batch_id,ab.name AS batch_name,
         COALESCE(s.section,'Unassigned') AS section,COUNT(DISTINCT s.student_id)::int AS count
         FROM academic_batches ab LEFT JOIN students s
           ON s.academic_batch_id=ab.academic_batch_id OR s.batch=ab.name
         WHERE ab.status='active' AND ${trainerAssigned}
         GROUP BY ab.academic_batch_id,ab.name,COALESCE(s.section,'Unassigned')
         HAVING COUNT(DISTINCT s.student_id)>0 ORDER BY ab.name,section`,
        [String(req.user.id)],
      ),
      pool.query(
        `SELECT s.student_id::text AS id,s.full_name AS name,s.roll_no AS roll_number,
         s.section,s.readiness_status,ROUND(AVG(er.overall_score_pct),1)::float AS average
         FROM students s JOIN academic_batches ab
           ON ab.academic_batch_id=s.academic_batch_id OR ab.name=s.batch
         JOIN evaluation_records er ON er.student_id=s.student_id
         JOIN import_batches ib ON ib.batch_id=er.batch_id
         WHERE ab.status='active' AND ${trainerAssigned}
           AND ib.import_status='CONFIRMED' AND ib.event_type='EXAM'
         GROUP BY s.student_id,s.full_name,s.roll_no,s.section,s.readiness_status
         ORDER BY AVG(er.overall_score_pct) DESC,s.full_name LIMIT 5`,
        [String(req.user.id)],
      ),
      pool.query(
        `SELECT ib.batch_id::text AS id,ib.event_title AS name,ib.event_date AS date,
         ab.name AS batch,COUNT(er.record_id)::int AS evaluated_count
         FROM import_batches ib JOIN academic_batches ab ON ab.academic_batch_id=ib.academic_batch_id
         LEFT JOIN evaluation_records er ON er.batch_id=ib.batch_id
         WHERE ib.import_status='CONFIRMED' AND ib.event_type='EXAM' AND ${trainerAssigned}
         GROUP BY ib.batch_id,ib.event_title,ib.event_date,ab.name
         ORDER BY ib.event_date DESC,ib.batch_id DESC LIMIT 5`,
        [String(req.user.id)],
      ),
    ]);
    return res.json({
      role: "trainer",
      totalStudents: stats.rows[0]?.total_students || 0,
      prCount: stats.rows[0]?.pr_count || 0,
      nprCount: stats.rows[0]?.npr_count || 0,
      assessmentsConducted: assessments.rows[0]?.count || 0,
      skillPerformance: skills.rows,
      performanceTrend: trend.rows.map((row) => ({ ...row, date: new Date(row.date).toISOString().slice(0, 10) })),
      sectionDistribution: sections.rows.map((row) => ({ batchId: row.batch_id, batchName: row.batch_name, section: row.section, count: row.count })),
      topStudents: topStudents.rows.map((row) => ({ id: row.id, name: row.name, rollNumber: row.roll_number,
        section: row.section || "", average: row.average, prStatus: row.readiness_status })),
      recentAssessments: recentAssessments.rows.map((row) => ({ id: row.id, name: row.name,
        date: new Date(row.date).toISOString().slice(0, 10), batch: row.batch, evaluatedCount: row.evaluated_count })),
    });
  } catch (error) { next(error); }
});

module.exports = router;
