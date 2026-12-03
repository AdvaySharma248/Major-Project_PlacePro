const { Router } = require("express");
const multer = require("multer");
const XLSX = require("xlsx");
const { pool, withTransaction, writeAuditLog } = require("../../../config/db");
const { recomputeAndSyncStudentReadiness } = require("../../../utils/student-metrics");
const { requireAuth, requireRole } = require("../../../middleware/auth.middleware");
const { trainerAssignmentSql, trainerIds } = require("../../../utils/trainer-batch-access");

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } }); //5mb

router.get("/domains", requireAuth, requireRole(["trainer", "student"]), async (_req, res, next) => {
  try {
    const { rows } = await pool.query(`SELECT d.domain_id, d.domain_code, d.name, d.description, d.is_active,
      COUNT(st.skill_id)::int AS parameter_count FROM evaluation_domains d
      LEFT JOIN skill_taxonomy st ON st.domain_id=d.domain_id AND st.deleted_at IS NULL
      GROUP BY d.domain_id ORDER BY d.domain_id`);
    res.json(rows.map((row) => ({ id: String(row.domain_id), code: row.domain_code, name: row.name,
      description: row.description || "", active: Boolean(row.is_active), parameterCount: row.parameter_count })));
  } catch (error) { next(error); }
});

router.get("/skills", requireAuth, requireRole(["trainer", "student"]), async (req, res, next) => {
  try {
    const active = req.query.active === "true" ? true : req.query.active === "false" ? false : null;
    const { rows } = await pool.query(`SELECT st.*, d.name AS domain_name FROM skill_taxonomy st
      JOIN evaluation_domains d ON d.domain_id=st.domain_id
      WHERE st.deleted_at IS NULL AND ($1::boolean IS NULL OR st.is_active=$1) ORDER BY st.skill_id`, [active]);
    res.json(rows.map((row) => ({ id: row.skill_code, numericId: String(row.skill_id), name: row.skill_name,
      domain: row.domain_name, domainId: String(row.domain_id), description: row.description || "",
      parameterType: row.parameter_type || "numeric", active: Boolean(row.is_active), defaultVisible: Boolean(row.default_visible) })));
  } catch (error) { next(error); }
});

router.get("/assessments", requireAuth, requireRole(["trainer"]), async (req, res, next) => {
  try {
    const { q, type, batchId, month, page = "1", pageSize = "10" } = req.query;
    const conditions = ["ib.import_status = 'CONFIRMED'", "ib.event_type='EXAM'", trainerAssignmentSql("ab", 1)];
    const params = [String(req.user.id)];

    if (q) {
      params.push(`%${q}%`);
      conditions.push(`ib.event_title ILIKE $${params.length}`);
    }
    if (batchId) {
      params.push(batchId);
      conditions.push(`CAST(ib.academic_batch_id AS TEXT) = $${params.length}`);
    }
    if (month) {
      params.push(`${month}%`);
      conditions.push(`TO_CHAR(ib.event_date, 'YYYY-MM') LIKE $${params.length}`);
    }

    const p = Math.max(1, parseInt(page, 10));
    const ps = Math.max(1, parseInt(pageSize, 10));

    const { rows } = await pool.query(
      `SELECT ib.*, COALESCE(ab.name, 'Unassigned') AS batch_name,
       COALESCE(u.full_name, 'Trainer') AS uploader_name,
       COUNT(er.record_id)::int AS evaluated_count,
       COALESCE(ROUND(AVG(er.overall_score_pct), 2), 0) AS average_score,
       COUNT(*) OVER() AS total_count
       FROM import_batches ib
       LEFT JOIN users u 
         ON u.user_id = ib.uploaded_by
       LEFT JOIN academic_batches ab
         ON ab.academic_batch_id = ib.academic_batch_id
       LEFT JOIN evaluation_records er 
         ON er.batch_id = ib.batch_id
       WHERE ${conditions.join(" AND ")}
       GROUP BY ib.batch_id, u.full_name, ab.name
       ORDER BY ib.event_date DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, ps, (p - 1) * ps]
    );

    res.json({
      items: rows.map((r) => ({
        id: String(r.batch_id),
        name: r.event_title,
        type: "exam",
        batchId: r.academic_batch_id ? String(r.academic_batch_id) : "default",
        batch: r.batch_name,
        date: new Date(r.event_date).toISOString().slice(0, 10),
        uploadedBy: { id: String(r.uploaded_by || ""), name: r.uploader_name },
        reviewed: Boolean(r.reviewed),
        canRollback: false,
        sourceId: String(r.batch_id),
        evaluatedCount: Number(r.evaluated_count),
        averageScore: Number(r.average_score),
      })),
      page: p,
      pageSize: ps,
      total: rows.length ? Number(rows[0].total_count) : 0,
    });
  } catch (err) {
    next(err);
  }
});

router.get("/assessments/:assessmentId", requireAuth, requireRole(["trainer"]), async (req, res, next) => {
  try {
    const batchRes = await pool.query(
      `SELECT ib.*, COALESCE(ab.name, 'Unassigned') AS batch_name,
       COALESCE(u.full_name, 'Trainer') AS uploader_name
       FROM import_batches ib
       LEFT JOIN users u 
         ON u.user_id = ib.uploaded_by
       LEFT JOIN academic_batches ab 
         ON ab.academic_batch_id = ib.academic_batch_id
       WHERE ib.batch_id = $1 AND ib.event_type='EXAM' AND ${trainerAssignmentSql("ab", 2)}`,
      [req.params.assessmentId, String(req.user.id)]
    );

    if (!batchRes.rows.length) {
      return res.status(404).json({ error: { code: "NOT_FOUND", message: "Assessment not found" } });
    }

    const r = batchRes.rows[0];
    const resultsRes = await pool.query(
      `SELECT er.student_id, s.full_name AS student_name, s.roll_no,
       er.marks_obtained, er.max_marks, er.overall_score_pct
       FROM evaluation_records er
       JOIN students s 
         ON s.student_id = er.student_id
       WHERE er.batch_id = $1
       ORDER BY er.overall_score_pct DESC, s.full_name ASC`,
      [r.batch_id]
    );

    res.json({
      id: String(r.batch_id),
      name: r.event_title,
      type: "exam",
      batchId: r.academic_batch_id ? String(r.academic_batch_id) : "default",
      batch: r.batch_name,
      date: new Date(r.event_date).toISOString().slice(0, 10),
      uploadedBy: { id: String(r.uploaded_by || ""), name: r.uploader_name },
      reviewed: Boolean(r.reviewed),
      canRollback: false,
      sourceId: String(r.batch_id),
      results: resultsRes.rows.map((er) => ({
        studentId: String(er.student_id),
        studentName: er.student_name,
        rollNumber: er.roll_no,
        marks: Number(er.marks_obtained),
        maxMarks: Number(er.max_marks),
        percentage: Number(er.overall_score_pct),
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.post("/assessment-imports/preview", requireAuth, requireRole(["trainer"]), upload.single("file"), async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        error: { code: "VALIDATION_ERROR", message: "Spreadsheet file is required" },
      });
    }

    const { name, batchId, date } = req.body;
    if (!batchId) return res.status(400).json({ error: { code: "INVALID_BATCH", message: "Select an assigned active batch" } });
    const batch = await pool.query(
      `SELECT trainer_ids FROM academic_batches WHERE academic_batch_id::text=$1 AND status='active'`,
      [String(batchId)]
    );
    if (!batch.rows.length) return res.status(400).json({ error: { code: "INVALID_BATCH", message: "Select an existing active batch" } });
    if (!trainerIds(batch.rows[0].trainer_ids).includes(String(req.user.id))) {
      return res.status(403).json({ error: { code: "FORBIDDEN", message: "You can only create assessments for assigned batches" } });
    }
    const workbook = XLSX.read(req.file.buffer, { type: "buffer", raw: true });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const matrix = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "" });

    if (matrix.length < 2) {
      return res.status(422).json({
        error: { code: "EMPTY_SHEET", message: "Spreadsheet must contain headers and at least one row" },
      });
    }

    const headers = matrix[0].map((h) => String(h).trim());
    const dataRows = matrix.slice(1).filter((r) => r.some((cell) => String(cell).trim() !== ""));
    const dbEventType = "EXAM";

    const { rows } = await pool.query(
      `INSERT INTO import_batches
       (uploaded_by, academic_batch_id, event_type, event_title, event_date, original_filename,
        headers, raw_preview_rows, column_mapping_config, total_rows_processed, import_status)
       VALUES ($1, $2, $3::event_type, $4, $5, $6, $7, $8, '{}'::jsonb, $9, 'PREVIEW')
       RETURNING batch_id`,
      [
        req.user.id,
        batchId && !isNaN(Number(batchId)) ? Number(batchId) : null,
        dbEventType,
        name || req.file.originalname,
        date || new Date().toISOString().slice(0, 10),
        req.file.originalname,
        JSON.stringify(headers),
        JSON.stringify(dataRows),
        dataRows.length,
      ]
    );

    res.status(201).json({
      importId: String(rows[0].batch_id),
      fileName: req.file.originalname,
      rowCount: dataRows.length,
      columnCount: headers.length,
      headers,
      sampleRows: dataRows.slice(0, 5),
      issues: [],
    });
  } catch (err) {
    next(err);
  }
});

router.post("/assessment-imports/:importId/confirm", requireAuth, requireRole(["trainer"]), async (req, res, next) => {
  try {
    const { rollNumberColumn, skillColumns } = req.body;
    const batchRes = await pool.query(`SELECT ib.* FROM import_batches ib
      JOIN academic_batches ab ON ab.academic_batch_id=ib.academic_batch_id
      WHERE ib.batch_id=$1 AND ib.event_type='EXAM' AND ${trainerAssignmentSql("ab", 2)}`,
      [req.params.importId, String(req.user.id)]);

    if (!batchRes.rows.length) {
      return res.status(404).json({ error: { code: "NOT_FOUND", message: "Import session not found" } });
    }

    const imp = batchRes.rows[0];
    if (String(imp.uploaded_by) !== String(req.user.id)) {
      return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'You can only confirm assessments you uploaded' } });
    }
    const headers = imp.headers;
    if (!Number.isInteger(rollNumberColumn) || rollNumberColumn < 0 || rollNumberColumn >= headers.length ||
        !Array.isArray(skillColumns) || !skillColumns.length || skillColumns.some(column => !column ||
          !Number.isInteger(column.columnIndex) || !Number.isFinite(column.maxMarks) || column.maxMarks <= 0)) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Choose a roll-number column and valid skill columns with positive maximum marks' } });
    }
    const dataRows = imp.raw_preview_rows;

    const skillRes = await pool.query(
      `SELECT skill_id, skill_code, parameter_type, is_active
       FROM skill_taxonomy WHERE deleted_at IS NULL`
    );
    const skillLookup = new Map();
    for (const s of skillRes.rows) {
      skillLookup.set(String(s.skill_id), s);
      skillLookup.set(String(s.skill_code), s);
    }

    const issues = [];
    for (const sc of skillColumns) {
      const meta = skillLookup.get(String(sc.skillId));
      if (!meta || !meta.is_active || meta.parameter_type !== "numeric") {
        issues.push({ row: 0, field: sc.skillId, message: `Skill '${sc.skillId}' is invalid or inactive` });
      }
      if (sc.columnIndex < 0 || sc.columnIndex >= headers.length) {
        issues.push({ row: 0, field: String(sc.columnIndex), message: `Column index ${sc.columnIndex} out of bounds` });
      }
    }

    if (issues.length) {
      return res.status(422).json({ error: { code: 'IMPORT_VALIDATION_FAILED', message: 'Spreadsheet contains validation errors', details: issues } });
    }
    const studentRes = await pool.query(
      `SELECT student_id, roll_no FROM students WHERE academic_batch_id=$1
       OR batch=(SELECT name FROM academic_batches WHERE academic_batch_id=$1)`,
      [imp.academic_batch_id],
    );
    const rollMap = new Map();
    for (const s of studentRes.rows) {
      rollMap.set(String(s.roll_no).toUpperCase(), Number(s.student_id));
    }

    const seenRolls = new Set();
    const validatedRows = [];
    const pendingReviews = [];

    dataRows.forEach((row, idx) => {
      const rowNum = idx + 2;
      const roll = String(row[rollNumberColumn] || "").trim().toUpperCase();
      const rawObj = {};
      headers.forEach((h, i) => (rawObj[h] = row[i]));

      if (!roll) {
        issues.push({ row: rowNum, field: "rollNumber", message: "Missing roll number" });
        return;
      }
      if (seenRolls.has(roll)) {
        issues.push({ row: rowNum, field: "rollNumber", message: `Duplicate roll number ${roll}` });
        return;
      }
      seenRolls.add(roll);

      const studentId = rollMap.get(roll);
      if (!studentId) {
        pendingReviews.push({ rowNum, roll, rawObj });
        return;
      }

      let totalMarks = 0;
      let totalMax = 0;
      const perSkill = [];

      for (const sc of skillColumns) {
        const rawVal = Number(row[sc.columnIndex]);
        const meta = skillLookup.get(String(sc.skillId));
        if (isNaN(rawVal) || rawVal < 0 || rawVal > sc.maxMarks) {
          issues.push({
            row: rowNum,
            field: headers[sc.columnIndex] || String(sc.columnIndex),
            message: `Score '${row[sc.columnIndex]}' must be between 0 and ${sc.maxMarks}`,
          });
          continue;
        }
        totalMarks += rawVal;
        totalMax += sc.maxMarks;
        perSkill.push({
          skillId: Number(meta.skill_id),
          marks: rawVal,
          maxMarks: sc.maxMarks,
          pct: Number(((rawVal / sc.maxMarks) * 100).toFixed(2)),
        });
      }

      validatedRows.push({
        studentId,
        rawObj,
        totalMarks,
        totalMax,
        overallPct: totalMax > 0 ? Number(((totalMarks / totalMax) * 100).toFixed(2)) : 0,
        perSkill,
      });
    });

    if (issues.length > 0) {
      await pool.query(`UPDATE import_batches SET validation_issues = $1 WHERE batch_id = $2`, [
        JSON.stringify(issues),
        imp.batch_id,
      ]);
      return res.status(422).json({
        error: {
          code: "IMPORT_VALIDATION_FAILED",
          message: "Spreadsheet contains validation errors",
          details: issues,
        },
      });
    }

    await withTransaction(async (client) => {
      const locked = await client.query(`SELECT import_status FROM import_batches WHERE batch_id = $1 FOR UPDATE`, [imp.batch_id]);
      if (locked.rows[0]?.import_status !== "PREVIEW") {
        const error = new Error("Import has already been confirmed");
        error.statusCode = 409;
        throw error;
      }
      await client.query(
        `UPDATE import_batches
         SET column_mapping_config = $1, import_status = 'CONFIRMED', total_rows_processed = $2
         WHERE batch_id = $3`,
        [JSON.stringify({ rollNumberColumn, skillColumns }), validatedRows.length, imp.batch_id]
      );

      for (const review of pendingReviews) {
        await client.query(
          `INSERT INTO import_student_reviews
           (import_batch_id, row_number, roll_no, raw_row, requested_by, status)
           VALUES ($1, $2, $3, $4, $5, 'PENDING')
           ON CONFLICT (import_batch_id, roll_no)
           DO UPDATE SET row_number = EXCLUDED.row_number, raw_row = EXCLUDED.raw_row
           WHERE import_student_reviews.status = 'PENDING'`,
          [
            imp.batch_id,
            review.rowNum,
            review.roll,
            JSON.stringify(review.rawObj),
            req.user.id,
          ]
        );
      }

      for (const vr of validatedRows) {
        const evalInsert = await client.query(
          `INSERT INTO evaluation_records
           (batch_id, student_id, trainer_id, marks_obtained, max_marks, overall_score_pct, raw_excel_row)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           RETURNING record_id`,
          [
            imp.batch_id,
            vr.studentId,
            req.user.id,
            vr.totalMarks,
            vr.totalMax,
            vr.overallPct,
            JSON.stringify(vr.rawObj),
          ]
        );
        const recordId = evalInsert.rows[0].record_id;

        for (const sk of vr.perSkill) {
          await client.query(
            `INSERT INTO skill_ratings
             (student_id, skill_id, marks_obtained, max_marks, score_percentage, source_type, source_id)
             VALUES ($1, $2, $3, $4, $5, $6::event_type, $7)`,
            [
              vr.studentId,
              sk.skillId,
              sk.marks,
              sk.maxMarks,
              sk.pct,
              imp.event_type,
              recordId,
            ]
          );
        }

        await recomputeAndSyncStudentReadiness(client, vr.studentId);
      }
    });

    await writeAuditLog(
      req.user.id,
      req.user.name,
      "Assessments",
      `Confirmed import ${imp.event_title} (${validatedRows.length} rows)`,
      "success"
    );

    res.status(201).json({
      id: String(imp.batch_id),
      name: imp.event_title,
      type: "exam",
      batchId: imp.academic_batch_id ? String(imp.academic_batch_id) : "default",
      date: new Date(imp.event_date).toISOString().slice(0, 10),
      uploadedBy: { id: String(req.user.id), name: req.user.name },
      reviewed: false,
      sourceId: String(imp.batch_id),
      results: validatedRows.map((vr) => ({
        studentId: String(vr.studentId),
        marks: vr.totalMarks,
        maxMarks: vr.totalMax,
        percentage: vr.overallPct,
      })),
      pendingReviews: pendingReviews.map((review) => ({
        row: review.rowNum,
        rollNumber: review.roll,
      })),
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
