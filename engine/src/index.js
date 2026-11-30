import { execFile as execFileCallback } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { translateDirect } from "./direct.js";

const execFile = promisify(execFileCallback);

const TARGETS = {
  python: "py",
  javascript: "js"
};

export class TranslationError extends Error {
  constructor(message, details = "") {
    super(message);
    this.name = "TranslationError";
    this.details = details;
  }
}

async function run(command, args, timeout) {
  try {
    return await execFile(command, args, {
      timeout,
      maxBuffer: 10 * 1024 * 1024,
      windowsHide: true
    });
  } catch (error) {
    throw new TranslationError(
      `Command failed: ${command}`,
      error.stderr || error.message
    );
  }
}

function prepareCSource(source) {
  let code = source.replace(
    /^\s*#\s*include\s*[<"]stdio\.h[>"]\s*$/gm,
    ""
  );

  const printfPattern =
    /\bprintf\s*\(\s*"((?:\\.|[^"\\])*)"\s*\)\s*;?/g;

  code = code.replace(printfPattern, (_match, literal) => {
    let output;

    try {
      output = JSON.parse(`"${literal}"`);
    } catch {
      throw new TranslationError(
        "Unsupported escape sequence in printf string."
      );
    }

    if (/%(?!%)/.test(output)) {
      throw new TranslationError(
        "ELVM mode does not yet support printf format placeholders."
      );
    }

    output = output.replace(/%%/g, "%");

    return Array.from(output)
      .map(character => `putchar(${character.codePointAt(0)});`)
      .join("\n");
  });

  if (/\bprintf\s*\(/.test(code)) {
    throw new TranslationError(
      'ELVM mode currently supports printf("literal text") only.'
    );
  }

  if (!/\bputchar\s*\(/.test(code)) {
    throw new TranslationError("No supported output operation was found.");
  }

  if (!/\bint\s+putchar\s*\(/.test(code)) {
    code = `int putchar(int);\n${code}`;
  }

  if (!/\bmain\s*\(/.test(code)) {
    code = `int main(void) {\n${code}\nreturn 0;\n}`;
  }

  return code;
}

async function translateWithElvm(source, targetLanguage, timeoutMs) {
  const target = TARGETS[targetLanguage];

  const compiler = process.env.ELVM_8CC ||
    "/tmp/synverter-research/ELVM/out/8cc";

  const backend = process.env.ELVM_ELC ||
    "/tmp/synverter-research/ELVM/out/elc";

  const directory = await mkdtemp(
    path.join(tmpdir(), "synverter-")
  );

  const sourceFile = path.join(directory, "input.c");
  const eirFile = path.join(directory, "output.eir");

  try {
    await writeFile(
      sourceFile,
      prepareCSource(source),
      "utf8"
    );

    await run(compiler, [
      "-S", sourceFile, "-o", eirFile
    ], timeoutMs);

    const result = await run(backend, [
      `-${target}`, eirFile
    ], timeoutMs);

    let code = result.stdout;

    if (targetLanguage === "javascript") {
      code = code
        .replace("var sys = require('sys');", "var sys = null;")
        .replace(
          "sys.print(String.fromCharCode(c & 255));",
          "process.stdout.write(String.fromCharCode(c & 255));"
        );
    }

    if (!code.trim()) {
      throw new TranslationError("ELVM generated empty output.");
    }

    return code;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export async function translate({
  source,
  sourceLanguage = "c",
  targetLanguage,
  backend = "direct",
  timeoutMs = 15000
}) {
  if (typeof source !== "string" || !source.trim()) {
    throw new TranslationError("Source code cannot be empty.");
  }

  if (sourceLanguage !== "c") {
    throw new TranslationError(
      `Unsupported source language: ${sourceLanguage}`
    );
  }

  if (!TARGETS[targetLanguage]) {
    throw new TranslationError(
      `Unsupported target language: ${targetLanguage}`
    );
  }

  try {
    let code;

    if (backend === "direct") {
      code = translateDirect(source, targetLanguage);
    } else if (backend === "elvm") {
      code = await translateWithElvm(
        source,
        targetLanguage,
        timeoutMs
      );
    } else {
      throw new TranslationError(
        `Unsupported backend: ${backend}`
      );
    }

    return {
      code,
      sourceLanguage,
      targetLanguage,
      engine: backend === "direct"
        ? "synverter-direct"
        : "elvm"
    };
  } catch (error) {
    if (error instanceof TranslationError) throw error;
    throw new TranslationError(error.message);
  }
}
