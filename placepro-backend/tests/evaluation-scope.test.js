const test = require("node:test");
const assert = require("node:assert/strict");
const { evaluationScope } = require("../src/gateway/evaluation-scope.middleware");

function invoke(method, path) {
  let nextCalled = false;
  let responseStatus;
  let responseBody;
  const req = { method, originalUrl: `/api/v1${path}` };
  const res = {
    status(value) {
      responseStatus = value;
      return this;
    },
    json(value) {
      responseBody = value;
      return this;
    },
  };
  evaluationScope(req, res, () => { nextCalled = true; });
  return { nextCalled, responseStatus, responseBody };
}

test("allows the retained evaluation API surface", () => {
  for (const [method, path] of [
    ["POST", "/auth/login"],
    ["GET", "/dashboard"],
    ["GET", "/students?page=2"],
    ["POST", "/students"],
    ["GET", "/students/17/assessments"],
    ["POST", "/assessment-imports/preview"],
    ["POST", "/companies/4/matches"],
    ["GET", "/batches/4/stats"],
    ["POST", "/batches"],
    ["GET", "/batches/4/assignment-candidates"],
    ["POST", "/batches/4/assign-students"],
    ["POST", "/batches/4/assign"],
    ["GET", "/skills"],
  ]) {
    assert.equal(invoke(method, path).nextCalled, true, `${method} ${path}`);
  }
});

test("blocks features outside the evaluation scope", () => {
  for (const [method, path] of [
    ["GET", "/users"],
    ["GET", "/me/profiles"],
    ["GET", "/me/projects"],
    ["GET", "/students/17/projects"],
    ["GET", "/audit-logs"],
    ["POST", "/domains"],
    ["PATCH", "/batches/4"],
  ]) {
    const result = invoke(method, path);
    assert.equal(result.nextCalled, false, `${method} ${path}`);
    assert.equal(result.responseStatus, 404);
    assert.equal(result.responseBody.error.code, "NOT_FOUND");
  }
});
