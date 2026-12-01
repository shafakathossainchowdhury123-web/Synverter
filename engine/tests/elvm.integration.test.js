import test from "node:test";
import assert from "node:assert/strict";
import { translate } from "../src/index.js";

const source = `
int putchar(int);

int main(void) {
    putchar(83);
    putchar(89);
    putchar(78);
    putchar(86);
    putchar(69);
    putchar(82);
    putchar(84);
    putchar(69);
    putchar(82);
    putchar(10);
    return 0;
}
`;

test("C translates into Python", async () => {
  const result = await translate({
    source,
    targetLanguage: "python"
  });

  assert.equal(result.engine, "elvm");
  assert.match(result.code, /import sys/);
});

test("C translates into modern-compatible JavaScript", async () => {
  const result = await translate({
    source,
    targetLanguage: "javascript"
  });

  assert.match(result.code, /process\.stdout\.write/);
  assert.doesNotMatch(result.code, /sys\.print/);
  assert.doesNotMatch(result.code, /require\('sys'\)/);
});
