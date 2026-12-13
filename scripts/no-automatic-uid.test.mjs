import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

for (const file of [
  "src/routes/register.tsx",
  "src/routes/_authenticated/account.tsx",
  "src/routes/_authenticated/admin/imports.tsx",
  "src/routes/_authenticated/admin/approvals.tsx",
  "src/lib/bulk-worker-history-import.ts",
]) {
  test(`${file} does not allocate automatic UIDs`, () => {
    const source = read(file);
    assert.doesNotMatch(source, /\b(generateUid|assignUidIfMissing|allocateUserUids)\b/);
    assert.doesNotMatch(source, /from\s+["'][^"']*\/uid(?:-counter)?["']/);
  });
}

test("retired UID endpoint responds without contacting PocketBase", async () => {
  const source = read("src/routes/api/uid-counter.ts");
  const ast = ts.createSourceFile("route.ts", source, ts.ScriptTarget.Latest, true);
  const route = ast.statements.find((node) => ts.isVariableStatement(node));
  const declaration = route.declarationList.declarations[0];
  const options = declaration.initializer.arguments[0].getText(ast);
  const { outputText } = ts.transpileModule(`(${options})`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  });
  const config = runInNewContext(outputText, { Response });
  const response = await config.server.handlers.POST();
  assert.equal(response.status, 410);
  assert.match((await response.json()).message, /ngừng cấp UID/);
  assert.doesNotMatch(source, /uid-counter-server|handleUidCounterRequest/);
});
