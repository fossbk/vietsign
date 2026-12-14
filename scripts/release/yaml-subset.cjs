function scanUnquoted(text, predicate) {
  let quote = null;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\' && quote === '"') {
        i += 1;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (predicate(ch, i, text)) return i;
  }
  return -1;
}

function stripComment(text) {
  const commentIndex = scanUnquoted(text, (ch, i, src) => ch === '#' && (i === 0 || /\s/.test(src[i - 1])));
  return (commentIndex === -1 ? text : text.slice(0, commentIndex)).trimEnd();
}

function unquote(value) {
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    return JSON.parse(value);
  }
  if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) {
    return value.slice(1, -1).replace(/''/g, "'");
  }
  return value;
}

function splitKeyValue(text) {
  const colonIndex = scanUnquoted(text, (ch, i, src) => ch === ':' && (i === src.length - 1 || /\s/.test(src[i + 1])));
  if (colonIndex === -1) return null;
  return {
    key: unquote(text.slice(0, colonIndex).trim()),
    rest: stripComment(text.slice(colonIndex + 1).trim()),
  };
}

function splitFlowList(inner) {
  const parts = [];
  let start = 0;
  let quote = null;
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i];
    if (quote) {
      if (ch === '\\' && quote === '"') i += 1;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === ',') {
      parts.push(inner.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(inner.slice(start));
  return parts;
}

function parseScalar(raw) {
  const value = stripComment(raw).trim();
  if (value === '' || value === 'null' || value === '~') return null;
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (/^-?\d+$/.test(value)) return Number(value);
  if (value.startsWith('[') && value.endsWith(']')) {
    const inner = value.slice(1, -1).trim();
    if (!inner) return [];
    return splitFlowList(inner).map(part => parseScalar(part));
  }
  return unquote(value);
}

function nextContentLine(lines, index) {
  let i = index;
  while (i < lines.length) {
    const trimmed = lines[i].trim();
    if (trimmed !== '' && !trimmed.startsWith('#')) return i;
    i += 1;
  }
  return lines.length;
}

function indentOf(line) {
  let count = 0;
  while (count < line.length && line[count] === ' ') count += 1;
  return count;
}

function parseBlockScalar(lines, startIndex, parentIndent, style) {
  let i = startIndex;
  let blockIndent = null;
  const collected = [];
  while (i < lines.length) {
    const line = lines[i];
    if (line.trim() === '') {
      collected.push('');
      i += 1;
      continue;
    }
    const ind = indentOf(line);
    if (ind <= parentIndent) break;
    if (blockIndent === null) blockIndent = ind;
    collected.push(line.slice(Math.min(blockIndent, ind)));
    i += 1;
  }
  if (style === '|+') {
    return {value: collected.join('\n') + '\n', next: i};
  }
  while (collected.length > 0 && collected[collected.length - 1] === '') {
    collected.pop();
  }
  const suffix = style === '|-' ? '' : '\n';
  return {value: collected.length > 0 ? collected.join('\n') + suffix : '', next: i};
}

function parseMappingValue(lines, nextIndex, keyIndent, rest) {
  if (rest === '|' || rest === '|-' || rest === '|+') {
    return parseBlockScalar(lines, nextIndex, keyIndent, rest);
  }
  if (rest !== '') {
    return {value: parseScalar(rest), next: nextIndex};
  }
  const upcoming = nextContentLine(lines, nextIndex);
  if (upcoming >= lines.length) return {value: null, next: upcoming};
  const upcomingIndent = indentOf(lines[upcoming]);
  const upcomingTrimmed = lines[upcoming].trim();
  if (upcomingIndent > keyIndent) {
    return parseNode(lines, upcoming, upcomingIndent);
  }
  if (upcomingIndent === keyIndent && (upcomingTrimmed.startsWith('- ') || upcomingTrimmed === '-')) {
    return parseSequence(lines, upcoming, upcomingIndent);
  }
  return {value: null, next: nextIndex};
}

function parseMapping(lines, startIndex, baseIndent, initialEntry = null) {
  const obj = {};
  let i = startIndex;
  if (initialEntry) {
    const {key, rest, lineIndent} = initialEntry;
    const parsed = parseMappingValue(lines, i, lineIndent, rest);
    obj[key] = parsed.value;
    i = parsed.next;
  }
  while (true) {
    i = nextContentLine(lines, i);
    if (i >= lines.length) break;
    const line = lines[i];
    const ind = indentOf(line);
    if (ind < baseIndent) break;
    if (ind > baseIndent) {
      throw new Error(`Unexpected indentation at line ${i + 1}: ${line}`);
    }
    const trimmed = line.trim();
    if (trimmed.startsWith('- ') || trimmed === '-') break;
    const pair = splitKeyValue(trimmed);
    if (!pair) {
      throw new Error(`Invalid YAML mapping line ${i + 1}: ${line}`);
    }
    const parsed = parseMappingValue(lines, i + 1, ind, pair.rest);
    obj[pair.key] = parsed.value;
    i = parsed.next;
  }
  return {value: obj, next: i};
}

function parseSequence(lines, startIndex, baseIndent) {
  const items = [];
  let i = startIndex;
  while (true) {
    i = nextContentLine(lines, i);
    if (i >= lines.length) break;
    const line = lines[i];
    const ind = indentOf(line);
    if (ind < baseIndent) break;
    if (ind > baseIndent) {
      throw new Error(`Unexpected sequence indentation at line ${i + 1}: ${line}`);
    }
    const trimmed = line.trim();
    if (!(trimmed.startsWith('- ') || trimmed === '-')) break;
    const afterDashRaw = trimmed === '-' ? '' : line.slice(ind + 1);
    const afterDash = afterDashRaw.trim();
    if (afterDash === '') {
      const upcoming = nextContentLine(lines, i + 1);
      if (upcoming < lines.length && indentOf(lines[upcoming]) > baseIndent) {
        const child = parseNode(lines, upcoming, indentOf(lines[upcoming]));
        items.push(child.value);
        i = child.next;
      } else {
        items.push(null);
        i += 1;
      }
      continue;
    }
    const pair = splitKeyValue(afterDash);
    if (pair) {
      const leadingSpaces = afterDashRaw.length - afterDashRaw.trimStart().length;
      const childIndent = ind + 1 + leadingSpaces;
      const mapped = parseMapping(lines, i + 1, childIndent, {
        key: pair.key,
        rest: pair.rest,
        lineIndent: childIndent,
      });
      items.push(mapped.value);
      i = mapped.next;
    } else {
      items.push(parseScalar(afterDash));
      i += 1;
    }
  }
  return {value: items, next: i};
}

function parseNode(lines, startIndex, baseIndent) {
  const idx = nextContentLine(lines, startIndex);
  if (idx >= lines.length) return {value: null, next: idx};
  const trimmed = lines[idx].trim();
  if (trimmed.startsWith('- ') || trimmed === '-') {
    return parseSequence(lines, idx, baseIndent);
  }
  return parseMapping(lines, idx, baseIndent);
}

function splitRawDocuments(content) {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const docs = [];
  let current = [];
  for (const line of lines) {
    if (/^---(?:\s*(?:#.*)?)?$/.test(line) || /^\.\.\.(?:\s*(?:#.*)?)?$/.test(line)) {
      docs.push(current);
      current = [];
      continue;
    }
    current.push(line);
  }
  docs.push(current);
  return docs;
}

function parseYamlDocuments(content) {
  const docs = [];
  for (const lines of splitRawDocuments(content)) {
    const first = nextContentLine(lines, 0);
    if (first >= lines.length) continue;
    const parsed = parseNode(lines, first, indentOf(lines[first]));
    const leftover = nextContentLine(lines, parsed.next);
    if (leftover < lines.length) {
      throw new Error(`Unexpected trailing YAML at line ${leftover + 1}: ${lines[leftover]}`);
    }
    if (parsed.value !== null) docs.push(parsed.value);
  }
  return docs;
}

module.exports = {
  parseYamlDocuments,
};
