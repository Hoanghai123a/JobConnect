import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const source = readFileSync(
  new URL("../src/routes/_authenticated/account.tsx", import.meta.url),
  "utf8",
);
const ast = ts.createSourceFile("account.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const profileForm = ast.statements.find(
  (node) => ts.isFunctionDeclaration(node) && node.name?.text === "UserProfileForm",
);
const effect = profileForm.body.statements.find(
  (node) => ts.isExpressionStatement(node)
    && ts.isCallExpression(node.expression)
    && node.expression.expression.getText(ast) === "useEffect",
).expression.arguments[0];
const effectCode = ts.transpileModule(`(${effect.getText(ast)})()`, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText;
const profileCode = ts.transpileModule(
  readFileSync(new URL("../src/lib/profile.ts", import.meta.url), "utf8"),
  { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } },
).outputText;
const profileContext = { exports: {} };
runInNewContext(profileCode, profileContext);

function runEffect(overrides = {}) {
  const messages = [];
  const destinations = [];
  // Deliberately omit CommonJS require: this callback runs in the browser.
  runInNewContext(effectCode, {
    user: { full_name: "Nguyễn Văn A", phone: "0912345678" },
    isAdmin: false,
    showIncomplete: true,
    isProfileComplete: profileContext.exports.isProfileComplete,
    toast: {
      info: (message) => messages.push(message),
      success: (message) => messages.push(message),
    },
    navigate: ({ to }) => destinations.push(to),
    ...overrides,
  });
  return { messages, destinations };
}

test("profile completeness helper is imported for browser use", () => {
  assert.ok(ast.statements.some((node) => ts.isImportDeclaration(node)
    && node.moduleSpecifier.text === "@/lib/profile"
    && node.importClause.namedBindings.elements.some(
      (binding) => binding.name.text === "isProfileComplete",
    )));
});

test("new account at /account?incomplete=1 stays on profile without crashing", () => {
  const result = runEffect();
  assert.deepEqual(result.destinations, []);
  assert.deepEqual(result.messages, ["Bổ sung đầy đủ thông tin để trải nghiệm tốt nhất"]);
});

test("complete account returns home", () => {
  const result = runEffect({ user: {
    full_name: "Nguyễn Văn A",
    phone: "0912345678",
    bank_name: "Ngân hàng",
    bank_account_number: "123456789",
    bank_account_name: "NGUYEN VAN A",
  } });
  assert.deepEqual(result.destinations, ["/"]);
  assert.equal(result.messages.length, 1);
});

test("normal account URL, admin and missing session do not prompt", () => {
  for (const overrides of [{ showIncomplete: false }, { isAdmin: true }, { user: null }]) {
    assert.deepEqual(runEffect(overrides), { messages: [], destinations: [] });
  }
});
