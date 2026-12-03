const test = require("node:test");
const assert = require("node:assert/strict");
const { evaluateMatches } = require("../src/services/companies/company-matching");

test("evaluation matching normalizes compatibility across retained skill weights", () => {
  const students = [
    { id: "1", name: "Eligible", cgpa: 8, scores: { dsa: 80, comm: 60 } },
    { id: "2", name: "Below cutoff", cgpa: 8, scores: { dsa: 50, comm: 90 } },
    { id: "3", name: "Low CGPA", cgpa: 6, scores: { dsa: 100, comm: 100 } },
  ];
  const criteria = [
    { skillId: "dsa", minCutoff: 60, weightage: 0.7, mandatory: true },
    { skillId: "comm", minCutoff: 50, weightage: 0.3, mandatory: false },
  ];

  const result = evaluateMatches(students, 7, criteria);

  assert.equal(result.find((entry) => entry.student.id === "1").compatibility, 74);
  assert.equal(result.find((entry) => entry.student.id === "1").eligible, true);
  assert.equal(result.find((entry) => entry.student.id === "2").eligible, false);
  assert.match(result.find((entry) => entry.student.id === "2").failedRequirements[0], /DSA score 50%/);
  assert.equal(result.find((entry) => entry.student.id === "3").eligible, false);
});
