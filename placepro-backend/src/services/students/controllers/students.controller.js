const { Router } = require("express");
const { pool, withTransaction } = require("../../../config/db");
const { buildStudentResponseObject } = require("../../../utils/student-metrics");
const { requireAuth, requireRole } = require("../../../middleware/auth.middleware");
const { normalizeBatchIdentity, trainerAssignmentSql } = require("../../../utils/trainer-batch-access");

const router = Router();

function trainerStudentScope(studentAlias, parameter) {
  return `EXISTS (SELECT 1 FROM academic_batches access_batch
    WHERE (access_batch.academic_batch_id=${studentAlias}.academic_batch_id OR access_batch.name=${studentAlias}.batch)
      AND ${trainerAssignmentSql("access_batch", parameter)})`;
}

function fail(statusCode, message, code = "VALIDATION") {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  throw error;
}

function validateSections(value) {
  if (!Array.isArray(value) || !value.length) fail(400, "Enter at least one section");
  const sections = value.map((section) => typeof section === "string" ? section.trim() : "");
  if (sections.some((section) => !/^[A-Za-z0-9][A-Za-z0-9 _-]{0,19}$/.test(section))) {
    fail(400, "Section names must contain 1-20 letters, numbers, spaces, underscores, or hyphens");
  }
  const normalized = sections.map((section) => section.toLowerCase());
  if (new Set(normalized).size !== sections.length) fail(400, "Duplicate section names are not allowed");
  return sections;
}

router.get("/batches", requireAuth, requireRole(["trainer"]), async (req, res, next) => {
  try {
    const showAll = req.query.scope === "all";
    const { rows } = await pool.query(
      `SELECT ab.academic_batch_id, ab.name, ab.department, ab.academic_years, ab.sections, ab.status,
       ${trainerAssignmentSql("ab", 1)} AS assigned,
       COUNT(DISTINCT s.student_id)::int AS student_count
       FROM academic_batches ab
       LEFT JOIN students s ON s.academic_batch_id=ab.academic_batch_id OR s.batch=ab.name
       WHERE ab.status='active' ${showAll ? "" : `AND ${trainerAssignmentSql("ab", 1)}`}
       GROUP BY ab.academic_batch_id ORDER BY ab.name`,
      [String(req.user.id)],
    );
    res.json(rows.map((row) => ({
      id: String(row.academic_batch_id), name: row.name, department: row.department,
      academicYears: row.academic_years || "", sections: row.sections || [], status: row.status,
      studentCount: row.student_count, assigned: row.assigned,
    })));
  } catch (error) { next(error); }
});

router.post("/batches", requireAuth, requireRole(["trainer"]), async (req, res, next) => {
  try {
    const { name, startYear, endYear } = req.body || {};
    const batchName = typeof name === "string" ? name.trim() : "";
    const start = Number(startYear);
    const end = Number(endYear);
    const currentYear = new Date().getUTCFullYear();
    if (!batchName || batchName.length > 100) fail(400, "Batch name is required (maximum 100 characters)");
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < currentYear - 20 || start > currentYear + 10 || end <= start || end - start > 8) {
      fail(400, "Enter a valid academic year range");
    }
    const sections = validateSections(req.body.sections);
    const academicYears = `${start}–${end}`;
    const created = await withTransaction(async (client) => {
      const existing = await client.query(
        `SELECT academic_batch_id FROM academic_batches
         WHERE lower(btrim(name))=lower(btrim($1)) OR replace(replace(academic_years,'–','-'),'—','-')=$2
         FOR UPDATE`,
        [batchName, `${start}-${end}`],
      );
      if (existing.rows.length) fail(409, "An academic batch with this name or year range already exists", "DUPLICATE_BATCH");
      const result = await client.query(
        `INSERT INTO academic_batches (name,department,academic_years,sections,trainer_ids,status)
         VALUES ($1,'Computer Science & Engineering',$2,$3::jsonb,jsonb_build_array($4::text),'active')
         RETURNING academic_batch_id,name,department,academic_years,sections,status`,
        [batchName, academicYears, JSON.stringify(sections), String(req.user.id)],
      );
      await client.query(
        `INSERT INTO audit_logs (actor_id,actor_name,module,action,status)
         VALUES ($1,$2,'Batches',$3,'success')`,
        [req.user.id, req.user.name, `Created assigned batch ${batchName} (${academicYears})`],
      );
      return result.rows[0];
    });
    res.status(201).json({
      id: String(created.academic_batch_id), name: created.name, department: created.department,
      academicYears: created.academic_years, sections: created.sections || [], status: created.status, studentCount: 0,
    });
  } catch (error) {
    if (error.code === "23505") return res.status(409).json({ error: { code: "DUPLICATE_BATCH", message: "This academic batch already exists" } });
    next(error);
  }
});

router.post("/batches/:batchId/assign", requireAuth, requireRole(["trainer"]), async (req, res, next) => {
  try {
    const assigned = await withTransaction(async (client) => {
      const result = await client.query(
        `SELECT academic_batch_id,name,trainer_ids FROM academic_batches
         WHERE academic_batch_id::text=$1 AND status='active' FOR UPDATE`,
        [req.params.batchId],
      );
      if (!result.rows.length) fail(404, "Batch not found", "NOT_FOUND");
      const batch = result.rows[0];
      const trainerIds = Array.isArray(batch.trainer_ids) ? batch.trainer_ids.map(String) : [];
      if (!trainerIds.includes(String(req.user.id))) {
        trainerIds.push(String(req.user.id));
        await client.query("UPDATE academic_batches SET trainer_ids=$1::jsonb WHERE academic_batch_id=$2", [JSON.stringify(trainerIds), batch.academic_batch_id]);
        await client.query(
          `INSERT INTO audit_logs (actor_id,actor_name,module,action,status)
           VALUES ($1,$2,'Batches',$3,'success')`,
          [req.user.id, req.user.name, `Assigned self to batch ${batch.name}`],
        );
      }
      return { batchId: String(batch.academic_batch_id), assigned: true };
    });
    res.json(assigned);
  } catch (error) { next(error); }
});

router.get("/batches/:batchId", requireAuth, requireRole(["trainer"]), async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT ab.academic_batch_id,ab.name,ab.department,ab.academic_years,ab.sections,ab.status,
       COUNT(s.student_id)::int AS student_count
       FROM academic_batches ab LEFT JOIN students s ON s.academic_batch_id=ab.academic_batch_id
       WHERE ab.academic_batch_id::text=$1 AND ab.status='active' AND ${trainerAssignmentSql("ab", 2)}
       GROUP BY ab.academic_batch_id`,
      [req.params.batchId, String(req.user.id)],
    );
    if (!rows.length) return res.status(404).json({ error: { code: "NOT_FOUND", message: "Batch not found" } });
    const row = rows[0];
    res.json({ id: String(row.academic_batch_id), name: row.name, department: row.department,
      academicYears: row.academic_years, sections: row.sections || [], status: row.status, studentCount: row.student_count });
  } catch (error) { next(error); }
});

router.get("/batches/:batchId/assignment-candidates", requireAuth, requireRole(["trainer"]), async (req, res, next) => {
  try {
    const batch = await pool.query(
      `SELECT academic_batch_id,name,sections FROM academic_batches ab
       WHERE academic_batch_id::text=$1 AND status='active' AND ${trainerAssignmentSql("ab", 2)}`,
      [req.params.batchId, String(req.user.id)],
    );
    if (!batch.rows.length) return res.status(404).json({ error: { code: "NOT_FOUND", message: "Batch not found" } });
    const target = batch.rows[0];
    const { rows } = await pool.query(
      `SELECT student_id,roll_no,full_name,batch,section,academic_batch_id FROM students
       WHERE academic_batch_id=$1 AND (section IS NULL OR NOT (section = ANY($2::text[])))
       ORDER BY full_name,student_id`,
      [target.academic_batch_id, target.sections || []],
    );
    const unmatched = await pool.query(
      `SELECT student_id,roll_no,full_name,batch,section,academic_batch_id FROM students
       WHERE academic_batch_id IS NULL ORDER BY student_id`,
    );
    const legacy = unmatched.rows.filter((student) => normalizeBatchIdentity(student.batch) === normalizeBatchIdentity(target.name));
    res.json([...rows, ...legacy].map((student) => ({
      id: String(student.student_id), rollNumber: student.roll_no, name: student.full_name,
      batch: student.batch, section: student.section || "", reason: student.academic_batch_id ? "missing-section" : "legacy-batch-name",
    })));
  } catch (error) { next(error); }
});

router.post("/batches/:batchId/assign-students", requireAuth, requireRole(["trainer"]), async (req, res, next) => {
  try {
    const ids = req.body?.studentIds;
    const section = typeof req.body?.section === "string" ? req.body.section.trim() : "";
    if (!Array.isArray(ids) || !ids.length || ids.some((id) => !/^\d+$/.test(String(id)))) fail(400, "Select valid student records");
    const uniqueIds = [...new Set(ids.map(String))];
    const result = await withTransaction(async (client) => {
      const batchResult = await client.query(
        `SELECT academic_batch_id,name,sections FROM academic_batches ab
         WHERE academic_batch_id::text=$1 AND status='active' AND ${trainerAssignmentSql("ab", 2)} FOR UPDATE`,
        [req.params.batchId, String(req.user.id)],
      );
      if (!batchResult.rows.length) fail(404, "Batch not found", "NOT_FOUND");
      const batch = batchResult.rows[0];
      if (!(batch.sections || []).includes(section)) fail(400, "Select a configured section");
      const locked = await client.query(
        `SELECT student_id,academic_batch_id,batch,section FROM students
         WHERE student_id=ANY($1::bigint[]) ORDER BY student_id FOR UPDATE`,
        [uniqueIds],
      );
      const eligible = locked.rows.filter((student) =>
        (String(student.academic_batch_id) === String(batch.academic_batch_id)
          && (!student.section || !batch.sections.includes(student.section)))
        || (student.academic_batch_id === null
          && normalizeBatchIdentity(student.batch) === normalizeBatchIdentity(batch.name)));
      if (eligible.length !== uniqueIds.length) fail(403, "One or more students are outside this recoverable batch scope", "FORBIDDEN");
      await client.query(
        `UPDATE students SET academic_batch_id=$1,batch=$2,section=$3 WHERE student_id=ANY($4::bigint[])`,
        [batch.academic_batch_id, batch.name, section, uniqueIds],
      );
      await client.query(
        `INSERT INTO audit_logs (actor_id,actor_name,module,action,status)
         VALUES ($1,$2,'Batches',$3,'success')`,
        [req.user.id, req.user.name, `Recovered ${uniqueIds.length} student assignment(s) in ${batch.name}, section ${section}`],
      );
      return { assigned: uniqueIds.length, batchId: String(batch.academic_batch_id), section };
    });
    res.json(result);
  } catch (error) { next(error); }
});

router.get("/batches/:batchId/stats", requireAuth, requireRole(["trainer"]), async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT ab.academic_batch_id, ab.name, ab.sections,
       COUNT(DISTINCT s.student_id)::int AS student_count,
       COUNT(DISTINCT s.student_id) FILTER (WHERE s.readiness_status='PR')::int AS pr_count,
       COUNT(DISTINCT s.student_id) FILTER (WHERE s.readiness_status='NPR')::int AS npr_count,
       COALESCE(ROUND(AVG(s.cgpa), 2), 0)::float AS average_cgpa
       FROM academic_batches ab LEFT JOIN students s ON s.academic_batch_id=ab.academic_batch_id OR s.batch=ab.name
       WHERE CAST(ab.academic_batch_id AS TEXT)=$1 AND ${trainerAssignmentSql("ab", 2)} GROUP BY ab.academic_batch_id`,
      [req.params.batchId, String(req.user.id)],
    );
    if (!rows.length) return res.status(404).json({ error: { code: "NOT_FOUND", message: "Batch not found" } });
    const row = rows[0];
    const sections = await pool.query(`SELECT section, COUNT(*)::int AS count FROM students
      WHERE (academic_batch_id=$1 OR batch=$2) AND section IS NOT NULL GROUP BY section ORDER BY section`, [row.academic_batch_id, row.name]);
    res.json({ batchId: String(row.academic_batch_id), studentCount: row.student_count, prCount: row.pr_count,
      nprCount: row.npr_count, averageCgpa: row.average_cgpa, domains: [], top: [], sectionCounts: sections.rows });
  } catch (error) { next(error); }
});

router.post("/students", requireAuth, requireRole(["trainer"]), async (req, res, next) => {
  try {
    const body = req.body || {};
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const rollNumber = typeof body.rollNumber === "string" ? body.rollNumber.trim().toUpperCase() : "";
    const section = typeof body.section === "string" ? body.section.trim() : "";
    const batchId = String(body.batchId || "");
    const cgpa = body.cgpa === undefined || body.cgpa === "" ? 0 : Number(body.cgpa);
    if (!name || name.length > 100) fail(400, "Student name is required (maximum 100 characters)");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120) fail(400, "Enter a valid student email address");
    if (!rollNumber || rollNumber.length > 50) fail(400, "Roll number is required (maximum 50 characters)");
    if (!/^\d+$/.test(batchId)) fail(400, "Select a valid batch");
    if (!Number.isFinite(cgpa) || cgpa < 0 || cgpa > 10) fail(400, "CGPA must be between 0 and 10");

    const student = await withTransaction(async (client) => {
      const batchResult = await client.query(
        `SELECT academic_batch_id,name,sections FROM academic_batches ab
         WHERE academic_batch_id::text=$1 AND status='active' AND ${trainerAssignmentSql("ab", 2)} FOR UPDATE`,
        [batchId, String(req.user.id)],
      );
      if (!batchResult.rows.length) fail(404, "Assigned batch not found", "NOT_FOUND");
      const batch = batchResult.rows[0];
      if (!(batch.sections || []).includes(section)) fail(400, "Select a configured section");
      const inserted = await client.query(
        `INSERT INTO students (academic_batch_id,roll_no,full_name,email,batch,branch,section,cgpa,average_score,readiness_status)
         VALUES ($1,$2,$3,$4,$5,'CSE',$6,$7,0,'NPR') RETURNING *`,
        [batch.academic_batch_id, rollNumber, name, email, batch.name, section, cgpa],
      );
      await client.query(
        `INSERT INTO audit_logs (actor_id,actor_name,module,action,status)
         VALUES ($1,$2,'Students',$3,'success')`,
        [req.user.id, req.user.name, `Added student ${rollNumber} to ${batch.name}, section ${section}`],
      );
      return buildStudentResponseObject(client, inserted.rows[0]);
    });
    res.status(201).json(student);
  } catch (error) {
    if (error.code === "23505") return res.status(409).json({ error: { code: "DUPLICATE", message: "A student with this email or roll number already exists" } });
    next(error);
  }
});

router.get("/students", requireAuth, requireRole(["trainer"]), async (req, res, next) => {
  try {
    const {
      q = "",
      batchId,
      section,
      prStatus,
      domain,
      domainId,
      page = "1",
      pageSize = "10",
      sort = "name_asc",
    } = req.query;

    const conditions = ["1=1"];
    const params = [];

    params.push(String(req.user.id));
    conditions.push(trainerStudentScope("s", params.length));

    if (q) {
      params.push(`%${q}%`);
      conditions.push(`
        (s.full_name ILIKE $${params.length} OR 
        s.roll_no ILIKE $${params.length} OR 
        s.email ILIKE $${params.length})
      `);
    }

    if (batchId) {
      params.push(batchId);
      conditions.push(`
        (CAST(s.academic_batch_id AS TEXT) = $${params.length} OR 
        s.batch = $${params.length})
      `);
    }

    if (section) {
      params.push(section);
      conditions.push(`s.section = $${params.length}`);
    }

    if (prStatus === "PR" || prStatus === "NPR") {
      params.push(prStatus);
      conditions.push(`s.readiness_status = $${params.length}::readiness_status`);
    }

    if (domainId || domain) {
      params.push(domainId || domain);
      conditions.push(`
        EXISTS (
          SELECT 1 
          FROM skill_ratings sr
          JOIN skill_taxonomy st 
            ON st.skill_id = sr.skill_id
          JOIN evaluation_domains d ON d.domain_id = st.domain_id
          WHERE sr.student_id = s.student_id 
            AND (CAST(d.domain_id AS TEXT) = $${params.length} OR lower(d.name) = lower($${params.length}))
          GROUP BY sr.student_id
          HAVING AVG(sr.score_percentage) < 60
        )
      `);
    }

    const orderMap = {
      cgpa_desc: "s.cgpa DESC NULLS LAST",
      cgpa_asc: "s.cgpa ASC NULLS LAST",
      name_asc: "LOWER(s.full_name) ASC",
      name_desc: "LOWER(s.full_name) DESC",
    };
    const orderBy = Object.hasOwn(orderMap, sort) ? orderMap[sort] : orderMap.name_asc;
    let p = /^\d+$/.test(page) && Number.isSafeInteger(Number(page)) ? Math.max(1, Number(page)) : 1;
    const ps = /^\d+$/.test(pageSize) ? Math.min(1000, Math.max(1, Number(pageSize))) : 10;

    const countRes = await pool.query(
      `SELECT COUNT(*) 
       FROM students s 
       WHERE ${conditions.join(" AND ")}`,
      params
    );

    const total = parseInt(countRes.rows[0].count, 10);
    p = Math.min(p, Math.max(1, Math.ceil(total / ps)));
    const offset = (p - 1) * ps;
    const rowsRes = await pool.query(
      `SELECT s.*, u.mobile_number FROM students s LEFT JOIN users u ON u.user_id=s.user_id
       WHERE ${conditions.join(" AND ")}
       ORDER BY ${orderBy}, s.student_id ASC
       LIMIT $${params.length + 1} 
       OFFSET $${params.length + 2}`,
      [...params, ps, offset]
    );

    const items = await Promise.all(rowsRes.rows.map((row) => buildStudentResponseObject(pool, row)));
    res.json({ items, page: p, pageSize: ps, total });
  } catch (err) {
    next(err);
  }
});

router.get("/students/:studentId", requireAuth, requireRole(["trainer"]), async (req, res, next) => {
  try {
    const params = [req.params.studentId];
    params.push(String(req.user.id));
    const access = ` AND ${trainerStudentScope("s", params.length)}`;
    const { rows } = await pool.query(
      `SELECT s.*, u.mobile_number FROM students s LEFT JOIN users u ON u.user_id=s.user_id WHERE student_id = $1${access}`,
      params
    );
    if (!rows.length) {
      return res.status(404).json({ error: { code: "NOT_FOUND", message: "Student not found" } });
    }
    res.json(await buildStudentResponseObject(pool, rows[0]));
  } catch (err) {
    next(err);
  }
});

router.get("/students/:studentId/assessments", requireAuth, requireRole(["trainer"]), async (req, res, next) => {
  try {
    const p = Math.max(1, parseInt(req.query.page || "1", 10));
    const ps = Math.max(1, parseInt(req.query.pageSize || "10", 10));
    const params = [req.params.studentId, ps, (p - 1) * ps];
    params.push(String(req.user.id));
    const access = ` AND ${trainerStudentScope("s", params.length)}`;
    const { rows } = await pool.query(
      `SELECT er.record_id, ib.batch_id, ib.event_title, ib.event_type, ib.event_date,
       er.marks_obtained, er.max_marks, er.overall_score_pct, COUNT(*) OVER() AS total_count
       FROM evaluation_records er
       JOIN students s ON s.student_id=er.student_id
       JOIN import_batches ib
         ON ib.batch_id = er.batch_id
       WHERE er.student_id = $1 
         ${access}
         AND ib.import_status = 'CONFIRMED' AND ib.event_type='EXAM'
       ORDER BY ib.event_date DESC, er.evaluated_at DESC
       LIMIT $2 OFFSET $3`,
      params
    );

    res.json({
      items: rows.map((r) => ({
        assessmentId: String(r.batch_id),
        name: r.event_title,
        type: "exam",
        date: new Date(r.event_date).toISOString().slice(0, 10),
        marks: Number(r.marks_obtained),
        maxMarks: Number(r.max_marks),
        percentage: Number(r.overall_score_pct),
      })),
      page: p,
      pageSize: ps,
      total: rows.length ? Number(rows[0].total_count) : 0,
    });
  } catch (err) {
    next(err);
  }
});

router.get("/me/student", requireAuth, requireRole(["student"]), async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT s.*, u.mobile_number FROM students s LEFT JOIN users u ON u.user_id=s.user_id WHERE s.user_id = $1 OR s.email = $2`,
      [req.user.id, req.user.email]
    );
    if (!rows.length) {
      return res.status(404).json({ error: { code: "NOT_FOUND", message: "Student profile not linked" } });
    }
    res.json(await buildStudentResponseObject(pool, rows[0]));
  } catch (err) {
    next(err);
  }
});

router.get("/me/assessments", requireAuth, requireRole(["student"]), async (req, res, next) => {
  try {
    let studentId = req.user.studentId;
    if (!studentId) {
      const stuRes = await pool.query(
        `SELECT student_id FROM students WHERE user_id = $1 OR email = $2`,
        [req.user.id, req.user.email]
      );
      if (stuRes.rows.length) studentId = String(stuRes.rows[0].student_id);
    }
    if (!studentId) {
      return res.json({ items: [], page: 1, pageSize: 0, total: 0 });
    }

    const { rows } = await pool.query(
      `SELECT ib.batch_id, ib.event_title, ib.event_type, ib.event_date,
       er.marks_obtained, er.max_marks, er.overall_score_pct
       FROM evaluation_records er
       JOIN import_batches ib 
         ON ib.batch_id = er.batch_id
       WHERE er.student_id = $1 
         AND ib.import_status = 'CONFIRMED' AND ib.event_type='EXAM'
       ORDER BY ib.event_date DESC`,
      [studentId]
    );

    res.json({
      items: rows.map((r) => ({
        assessmentId: String(r.batch_id),
        name: r.event_title,
        type: "exam",
        date: new Date(r.event_date).toISOString().slice(0, 10),
        marks: Number(r.marks_obtained),
        maxMarks: Number(r.max_marks),
        percentage: Number(r.overall_score_pct),
      })),
      page: 1,
      pageSize: rows.length,
      total: rows.length,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
