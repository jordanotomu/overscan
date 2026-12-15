/**
 * JSON with short objects and arrays kept on one line, the way people write
 * scene files by hand. A message or a list row reads better as a row.
 */
export function formatDocument(value: unknown, width = 110): string {
  const write = (v: unknown, indent: string, used: number): string => {
    const flat = inline(v);
    if (flat.length + indent.length + used <= width || v === null || typeof v !== 'object') return flat;
    const deeper = `${indent}  `;
    if (Array.isArray(v)) return `[\n${v.map((item) => deeper + write(item, deeper, 1)).join(',\n')}\n${indent}]`;
    const entries = Object.entries(v).filter(([, item]) => item !== undefined);
    const lines = entries.map(([key, item]) => {
      const name = `${JSON.stringify(key)}: `;
      return deeper + name + write(item, deeper, name.length + 1);
    });
    return `{\n${lines.join(',\n')}\n${indent}}`;
  };
  // The document itself and its scenes are always broken out.
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return write(value, '', 0) + '\n';
  const top = Object.entries(value).map(([key, item]) => {
    if (key !== 'scenes' || !Array.isArray(item)) return `  ${JSON.stringify(key)}: ${write(item, '  ', key.length + 4)}`;
    return `  "scenes": [\n${item.map((scene) => `    ${write(scene, '    ', 1)}`).join(',\n')}\n  ]`;
  });
  return `{\n${top.join(',\n')}\n}\n`;
}

function inline(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(inline).join(', ')}]`;
  if (v !== null && typeof v === 'object') {
    const entries = Object.entries(v).filter(([, item]) => item !== undefined);
    return entries.length ? `{ ${entries.map(([k, item]) => `${JSON.stringify(k)}: ${inline(item)}`).join(', ')} }` : '{}';
  }
  return JSON.stringify(v);
}
