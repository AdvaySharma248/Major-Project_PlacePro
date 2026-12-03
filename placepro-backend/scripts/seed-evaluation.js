const bcrypt = require("bcryptjs");
const { pool, withTransaction } = require("../src/config/db");

const trainerPassword = process.env.EVALUATION_TRAINER_PASSWORD;
const studentPassword = process.env.EVALUATION_STUDENT_PASSWORD;
if (!trainerPassword || !studentPassword || trainerPassword.length < 12 || studentPassword.length < 12) {
  throw new Error("Set EVALUATION_TRAINER_PASSWORD and EVALUATION_STUDENT_PASSWORD to values of at least 12 characters.");
}

const trainer = {
  email: (process.env.EVALUATION_TRAINER_EMAIL || "trainer.evaluation@campus.edu").trim().toLowerCase(),
  name: process.env.EVALUATION_TRAINER_NAME || "Evaluation Trainer",
};
const student = {
  email: (process.env.EVALUATION_STUDENT_EMAIL || "student.evaluation@campus.edu").trim().toLowerCase(),
  name: process.env.EVALUATION_STUDENT_NAME || "Evaluation Student",
  roll: process.env.EVALUATION_STUDENT_ROLL || "EVAL001",
};
const batchName = process.env.EVALUATION_BATCH_NAME || "Evaluation CSE 2024-2028";

(async () => {
  try {
    const database = await pool.query("SELECT current_database() AS name");
    if (!/(evaluation|demo|test|sandbox)/i.test(database.rows[0].name)) {
      throw new Error(`Refusing to seed database '${database.rows[0].name}': use an isolated evaluation database.`);
    }
    const [trainerHash, studentHash] = await Promise.all([
      bcrypt.hash(trainerPassword, 12),
      bcrypt.hash(studentPassword, 12),
    ]);
    await withTransaction(async (client) => {
      const trainerUser = await client.query(
        `INSERT INTO users (email,password_hash,full_name,role,title,status,must_change_password)
         VALUES ($1,$2,$3,'TRAINER','Technical Trainer','active',FALSE)
         ON CONFLICT (email) DO UPDATE SET password_hash=EXCLUDED.password_hash,full_name=EXCLUDED.full_name,
           role='TRAINER',title=EXCLUDED.title,status='active',must_change_password=FALSE,auth_version=users.auth_version+1
         RETURNING user_id`,
        [trainer.email, trainerHash, trainer.name],
      );
      const studentUser = await client.query(
        `INSERT INTO users (email,password_hash,full_name,role,title,status,must_change_password)
         VALUES ($1,$2,$3,'STUDENT','Student','active',FALSE)
         ON CONFLICT (email) DO UPDATE SET password_hash=EXCLUDED.password_hash,full_name=EXCLUDED.full_name,
           role='STUDENT',title='Student',status='active',must_change_password=FALSE,auth_version=users.auth_version+1
         RETURNING user_id`,
        [student.email, studentHash, student.name],
      );
      const batch = await client.query(
        `INSERT INTO academic_batches (name,department,academic_years,sections,trainer_ids,status)
         VALUES ($1,'Computer Science & Engineering','2024-2028','["A"]'::jsonb,jsonb_build_array($2::text),'active')
         ON CONFLICT (name) DO UPDATE SET status='active',sections='["A"]'::jsonb,trainer_ids=jsonb_build_array($2::text)
         RETURNING academic_batch_id`,
        [batchName, String(trainerUser.rows[0].user_id)],
      );
      await client.query(
        `INSERT INTO students (user_id,academic_batch_id,roll_no,full_name,email,batch,branch,section,cgpa,average_score,readiness_status)
         VALUES ($1,$2,$3,$4,$5,$6,'CSE','A',0,0,'NPR')
         ON CONFLICT (roll_no) DO UPDATE SET user_id=EXCLUDED.user_id,academic_batch_id=EXCLUDED.academic_batch_id,
           full_name=EXCLUDED.full_name,email=EXCLUDED.email,batch=EXCLUDED.batch,branch='CSE',section='A'`,
        [studentUser.rows[0].user_id, batch.rows[0].academic_batch_id, student.roll, student.name, student.email, batchName],
      );
      await client.query(
        `INSERT INTO evaluation_domains (domain_code,name,description,is_active)
         VALUES ('core_cs','Core Computer Science','Retained evaluation skills',TRUE)
         ON CONFLICT DO NOTHING`,
      );
      const domain = await client.query(`UPDATE evaluation_domains SET is_active=TRUE
        WHERE lower(btrim(name))='core computer science' RETURNING domain_id`);
      for (const [code, name] of [["dsa", "Data Structures and Algorithms"], ["dbms", "Database Management Systems"], ["comm", "Communication"]]) {
        await client.query(
          `INSERT INTO skill_taxonomy (skill_code,skill_name,domain_id,description,parameter_type,is_active,default_visible)
           VALUES ($1,$2,$3,'Evaluation skill','numeric',TRUE,TRUE)
           ON CONFLICT (skill_code) DO UPDATE SET skill_name=EXCLUDED.skill_name,is_active=TRUE,deleted_at=NULL`,
          [code, name, domain.rows[0].domain_id],
        );
      }
    });
    console.log("Evaluation Trainer, Student, batch, section, assignment, domain, and skills are ready.");
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
