function tokenize(source) {
  const tokens = [];
  let i = 0;

  while (i < source.length) {
    const rest = source.slice(i);

    if (/^\s+/.test(rest)) {
      i += rest.match(/^\s+/)[0].length;
      continue;
    }

    if (rest.startsWith("//")) {
      const end = source.indexOf("\n", i);
      i = end === -1 ? source.length : end + 1;
      continue;
    }

    if (rest.startsWith("/*")) {
      const end = source.indexOf("*/", i + 2);
      if (end === -1) throw new Error("Unclosed block comment.");
      i = end + 2;
      continue;
    }

    if (source[i] === '"') {
      let j = i + 1;
      let escaped = false;

      while (j < source.length) {
        const char = source[j];

        if (!escaped && char === '"') break;

        if (!escaped && char === "\\") {
          escaped = true;
        } else {
          escaped = false;
        }

        j++;
      }

      if (j >= source.length) {
        throw new Error("Unclosed string literal.");
      }

      tokens.push({
        type: "string",
        value: source.slice(i, j + 1)
      });

      i = j + 1;
      continue;
    }

    const identifier = rest.match(/^[A-Za-z_][A-Za-z0-9_]*/);
    if (identifier) {
      tokens.push({ type: "identifier", value: identifier[0] });
      i += identifier[0].length;
      continue;
    }

    const number = rest.match(/^\d+/);
    if (number) {
      tokens.push({ type: "number", value: number[0] });
      i += number[0].length;
      continue;
    }

    if ("(){};,".includes(source[i])) {
      tokens.push({ type: "symbol", value: source[i] });
      i++;
      continue;
    }

    throw new Error(`Unsupported C syntax near: ${rest.slice(0, 20)}`);
  }

  return tokens;
}

function parse(source) {
  source = source.replace(
    /^\s*#\s*include\s*[<"]stdio\.h[>"]\s*$/gm,
    ""
  );

  const tokens = tokenize(source);
  let position = 0;

  const peek = () => tokens[position];

  function take(value) {
    const token = peek();

    if (!token || token.value !== value) {
      throw new Error(`Expected '${value}' in C source.`);
    }

    position++;
    return token;
  }

  function parseStatement() {
    const token = peek();

    if (!token) return null;

    if (token.value === "printf" || token.value === "puts") {
      const operation = token.value;
      position++;

      take("(");

      const stringToken = peek();

      if (!stringToken || stringToken.type !== "string") {
        throw new Error(
          `${operation} currently supports string literals only.`
        );
      }

      position++;
      const value = JSON.parse(stringToken.value);

      take(")");
      take(";");

      return { type: operation, value };
    }

    if (token.value === "return") {
      position++;

      if (peek()?.type === "number") {
        position++;
      } else if (peek()?.value !== ";") {
        throw new Error("Only integer return values are supported.");
      }

      take(";");
      return { type: "return" };
    }

    throw new Error(`Unsupported C statement: '${token.value}'.`);
  }

  const statements = [];

  // Parse an optional int main() or int main(void) function.
  if (peek()?.value === "int") {
    position++;
    take("main");
    take("(");

    if (peek()?.value === "void") position++;

    take(")");
    take("{");

    while (peek() && peek().value !== "}") {
      statements.push(parseStatement());
    }

    take("}");
  } else {
    // Also allow snippets containing statements without main().
    while (peek()) {
      statements.push(parseStatement());
    }
  }

  if (position !== tokens.length) {
    throw new Error("Unexpected code after the main function.");
  }

  return statements;
}

export function translateDirect(source, targetLanguage) {
  const statements = parse(source);
  const lines = [];

  if (targetLanguage === "python") {
    for (const item of statements) {
      if (item.type === "printf") {
        lines.push(
          `print(${JSON.stringify(item.value)}, end="")`
        );
      } else if (item.type === "puts") {
        lines.push(`print(${JSON.stringify(item.value)})`);
      }
    }

    if (!lines.length) lines.push("pass");

    return lines.join("\n") + "\n";
  }

  if (targetLanguage === "javascript") {
    for (const item of statements) {
      if (item.type === "printf") {
        lines.push(
          `process.stdout.write(${JSON.stringify(item.value)});`
        );
      } else if (item.type === "puts") {
        lines.push(`console.log(${JSON.stringify(item.value)});`);
      }
    }

    if (!lines.length) lines.push("// No output statements.");

    return lines.join("\n") + "\n";
  }

  throw new Error(`Unsupported target language: ${targetLanguage}`);
}
