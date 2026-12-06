
'use strict';

/*
 * BOOKMAXXING SECURITY AUDITOR v4
 *
 * Defensive, read-only static security checks.
 * Never executes project files or modifies source files.
 *
 * Outputs:
 *   - security-report.json
 *   - security-report.sarif
 *
 * Scans source and production build separately.
 */

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

const REPORT_JSON = path.join(ROOT, 'security-report.json');
const REPORT_SARIF = path.join(ROOT, 'security-report.sarif');

const VERSION = '4.0.0';

const TARGETS = [
  { path: 'src', scope: 'source' },
  { path: 'index.html', scope: 'source' },
  { path: 'data', scope: 'source' },
  { path: 'public', scope: 'source' },
  { path: 'scripts', scope: 'source' },
  { path: 'package.json', scope: 'source' },
  { path: 'package-lock.json', scope: 'source' },
  { path: 'yarn.lock', scope: 'source' },
  { path: 'pnpm-lock.yaml', scope: 'source' },

  // Production output is inspected separately.
  { path: 'dist', scope: 'production' }
];

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  '.next',
  '.cache',
  'coverage',
  'build',
  '.turbo'
]);

const IGNORE = new Set([
  // Add exact relative paths here when necessary.
]);

const EXTENSIONS = new Set([
  '.js', '.mjs', '.cjs',
  '.ts', '.tsx', '.jsx',
  '.html', '.htm',
  '.vue', '.svelte',
  '.json', '.css', '.svg',
  '.env', '.yaml', '.yml',
  '.lock'
]);

const URL_FIELDS = new Set([
  'url',
  'href',
  'src',
  'action',
  'formaction',
  'poster',
  'redirect',
  'redirecturl',
  'callbackurl',
  'returnurl',
  'endpoint'
]);

const findings = [];
const findingKeys = new Set();
const scannedFiles = [];

let scanned = 0;

// --------------------------------------------------
// Security rules
// --------------------------------------------------

const rules = [
  // XSS / DOM sinks
  {
    id: 'XSS-001',
    severity: 'HIGH',
    description: 'Unsafe HTML insertion (.innerHTML)',
    pattern: /\.innerHTML\s*=/g
  },
  {
    id: 'XSS-002',
    severity: 'HIGH',
    description: 'Unsafe HTML insertion (.outerHTML)',
    pattern: /\.outerHTML\s*=/g
  },
  {
    id: 'XSS-003',
    severity: 'HIGH',
    description: 'Unsafe insertAdjacentHTML usage',
    pattern: /\.insertAdjacentHTML\s*\(/g
  },
  {
    id: 'XSS-004',
    severity: 'HIGH',
    description: 'document.write / writeln usage',
    pattern: /\bdocument\.write(?:ln)?\s*\(/g
  },
  {
    id: 'XSS-005',
    severity: 'HIGH',
    description: 'React dangerouslySetInnerHTML',
    pattern: /\bdangerouslySetInnerHTML\s*=/g
  },
  {
    id: 'XSS-006',
    severity: 'HIGH',
    description: 'Inline event handler attribute',
    pattern: /\son[a-z]+\s*=\s*["']/gi
  },
  {
    id: 'XSS-007',
    severity: 'HIGH',
    description: 'iframe srcdoc attribute',
    pattern: /\ssrcdoc\s*=/gi
  },

  // Dynamic execution
  {
    id: 'CODE-001',
    severity: 'HIGH',
    description: 'eval() usage',
    pattern: /\beval\s*\(/g
  },
  {
    id: 'CODE-002',
    severity: 'HIGH',
    description: 'new Function() constructor',
    pattern: /\bnew\s+Function\s*\(/g
  },
  {
    id: 'CODE-003',
    severity: 'HIGH',
    description: 'String-based setTimeout/setInterval',
    pattern: /\b(?:setTimeout|setInterval)\s*\(\s*["'`]/g
  },

  // Framing
  {
    id: 'FRAME-001',
    severity: 'MEDIUM',
    description: 'iframe element present',
    pattern: /<iframe\b/gi
  },

  // Credentials
  {
    id: 'SECRET-001',
    severity: 'HIGH',
    description: 'Possible hardcoded API key or secret',
    pattern: /(?:api[_-]?key|secret|token|password|auth[_-]?token|access[_-]?token|private[_-]?key|client[_-]?secret)\s*[:=]\s*['"`][A-Za-z0-9_\-/.+=]{16,}['"`]/gi
  },
  {
    id: 'SECRET-002',
    severity: 'HIGH',
    description: 'Possible AWS Access Key ID',
    pattern: /\bAKIA[0-9A-Z]{16}\b/g
  },
  {
    id: 'SECRET-003',
    severity: 'HIGH',
    description: 'Possible AWS Secret Access Key',
    pattern: /(?:aws)?_?secret_?(?:access)?_?key\s*[:=]\s*['"`][A-Za-z0-9/+=]{40}['"`]/gi
  },
  {
    id: 'SECRET-004',
    severity: 'HIGH',
    description: 'Possible private key block',
    pattern: /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/g
  },
  {
    id: 'SECRET-005',
    severity: 'HIGH',
    description: 'Possible GitHub/GitLab/Bitbucket token',
    pattern: /\b(?:gh[pousr]|glpat|bitbucket)_[A-Za-z0-9_]{20,}\b/g
  },
  {
    id: 'SECRET-006',
    severity: 'HIGH',
    description: 'Possible Slack/Discord token',
    pattern: /\bxox[baprs]-[A-Za-z0-9-]{20,}\b|\b(?:discord|telegram)[_-]?[A-Za-z0-9_-]{25,}\b/gi
  },
  {
    id: 'SECRET-007',
    severity: 'HIGH',
    description: 'Possible Stripe secret key',
    pattern: /\bsk_live_[0-9a-zA-Z]{24,}\b/g
  },
  {
    id: 'SECRET-008',
    severity: 'HIGH',
    description: 'Possible Google API key',
    pattern: /\bAIza[0-9A-Za-z_-]{35}\b/g
  },
  {
    id: 'SECRET-009',
    severity: 'MEDIUM',
    description: 'Possible JWT',
    pattern: /\beyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_.+/=-]+\b/g
  }
];

// --------------------------------------------------
// Finding management
// --------------------------------------------------

function addFinding(file, scope, rule, line, evidence) {
  const relative = path.relative(ROOT, file).split(path.sep).join('/');

  const finding = {
    id: rule.id,
    severity: rule.severity,
    description: rule.description,
    file: relative,
    scope,
    line: Math.max(1, line || 1),
    evidence: String(evidence || '').trim().slice(0, 180)
  };

  const key = [
    finding.id,
    finding.file,
    finding.line,
    finding.evidence
  ].join('|');

  if (findingKeys.has(key)) return;

  findingKeys.add(key);
  findings.push(finding);
}

function shouldIgnore(file) {
  const relative = path.relative(ROOT, file)
    .split(path.sep)
    .join('/');

  const selfFiles = new Set([
    'scripts/security-audit.js'
  ]);

  return IGNORE.has(relative) || selfFiles.has(relative);
}

function getLineNumber(content, offset) {
  return content.slice(0, offset).split('\n').length;
}

// --------------------------------------------------
// URL validation
// --------------------------------------------------

function inspectUrl(value, file, scope, line, location = '') {
  if (typeof value !== 'string') return;

  const cleaned = value
    .replace(/[\u0000-\u0020\u007f]/g, '')
    .trim();

  if (!cleaned) return;

  const schemeMatch = cleaned.match(/^([a-z][a-z0-9+.-]*):/i);

  if (!schemeMatch) return;

  const scheme = schemeMatch[1].toLowerCase();

  const dangerousSchemes = {
    javascript: {
      id: 'URL-001',
      severity: 'HIGH',
      description: 'Dangerous javascript: URL'
    },
    vbscript: {
      id: 'URL-003',
      severity: 'HIGH',
      description: 'Dangerous vbscript: URL'
    }
  };

  if (dangerousSchemes[scheme]) {
    const rule = dangerousSchemes[scheme];

    addFinding(
      file,
      scope,
      rule,
      line,
      `${location} ${value}`
    );

    return;
  }

  if (scheme === 'data') {
    if (/^data:text\/html(?:[;,]|$)/i.test(cleaned)) {
      addFinding(file, scope, {
        id: 'URL-002',
        severity: 'HIGH',
        description: 'HTML data: URL'
      }, line, `${location} ${value}`);
    }

    return;
  }

  // Allow only expected URL schemes for actual links.
  const allowedSchemes = new Set([
    'http',
    'https',
    'mailto',
    'tel'
  ]);

  if (!allowedSchemes.has(scheme)) {
    addFinding(file, scope, {
      id: 'URL-004',
      severity: 'MEDIUM',
      description: `Unexpected URL scheme: ${scheme}`
    }, line, `${location} ${value}`);
  }
}

// --------------------------------------------------
// HTML inspection
// --------------------------------------------------

function inspectHTML(content, file, scope) {
  const tagPattern = /<[a-z][^>]*>/gi;

  let tagMatch;

  while ((tagMatch = tagPattern.exec(content)) !== null) {
    const tag = tagMatch[0];
    const tagLine = getLineNumber(content, tagMatch.index);

    // Inspect real URL attributes, not text or titles.
    const attributePattern =
      /\b(href|src|action|formaction|poster|data)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;

    let attributeMatch;

    while ((attributeMatch = attributePattern.exec(tag)) !== null) {
      const attribute = attributeMatch[1].toLowerCase();

      const value =
        attributeMatch[2] ??
        attributeMatch[3] ??
        attributeMatch[4] ??
        '';

      inspectUrl(
        value,
        file,
        scope,
        tagLine,
        `HTML ${attribute}:`
      );
    }

    // target="_blank" needs rel protection.
    if (/\btarget\s*=\s*["_']_blank["_']/i.test(tag)) {
      const relMatch = tag.match(/\brel\s*=\s*["']([^"']*)["']/i);
      const relValues = relMatch
        ? relMatch[1].toLowerCase().split(/\s+/)
        : [];

      if (
        !relValues.includes('noopener') ||
        !relValues.includes('noreferrer')
      ) {
        addFinding(file, scope, {
          id: 'LINK-001',
          severity: 'MEDIUM',
          description: 'target="_blank" should include noopener and noreferrer'
        }, tagLine, tag);
      }
    }
  }
}

// --------------------------------------------------
// JSON inspection
// --------------------------------------------------

function inspectJSONValues(value, file, scope, location = '$', key = '') {
  if (typeof value === 'string') {
    if (URL_FIELDS.has(key.toLowerCase())) {
      inspectUrl(value, file, scope, 1, `JSON ${location}:`);
    }

    return;
  }

  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      inspectJSONValues(
        item,
        file,
        scope,
        `${location}[${index}]`,
        key
      );
    });

    return;
  }

  if (value && typeof value === 'object') {
    for (const [childKey, item] of Object.entries(value)) {
      inspectJSONValues(
        item,
        file,
        scope,
        `${location}.${childKey}`,
        childKey
      );
    }
  }
}

function inspectJSON(content, file, scope) {
  let parsed;

  try {
    parsed = JSON.parse(content);
  } catch (error) {
    addFinding(file, scope, {
      id: 'JSON-001',
      severity: 'HIGH',
      description: 'Invalid JSON syntax'
    }, 1, error.message);

    return;
  }

  inspectJSONValues(parsed, file, scope);
}

// --------------------------------------------------
// Source scanning
// --------------------------------------------------

function inspectFile(file, scope) {
  if (shouldIgnore(file)) return;

  let content;

  try {
    content = fs.readFileSync(file, 'utf8');
  } catch (error) {
    addFinding(file, scope, {
      id: 'IO-001',
      severity: 'MEDIUM',
      description: 'Could not read file'
    }, 1, error.message);

    return;
  }

  scanned++;
  scannedFiles.push({
    file: path.relative(ROOT, file).split(path.sep).join('/'),
    scope
  });

  const extension = path.extname(file).toLowerCase();
  const isHTML = ['.html', '.htm', '.vue', '.svelte'].includes(extension);
  const isJSON = extension === '.json';

  if (isHTML) {
    inspectHTML(content, file, scope);
  }

  if (isJSON) {
    inspectJSON(content, file, scope);
  }

  const lines = content.split(/\r?\n/);

  for (const rule of rules) {
    for (let index = 0; index < lines.length; index++) {
      const line = lines[index];

      rule.pattern.lastIndex = 0;

      let match;

      while ((match = rule.pattern.exec(line)) !== null) {
        // Ignore ordinary HTML content for code-only checks.
        if (
          isHTML &&
          ['CODE-001', 'CODE-002', 'CODE-003'].includes(rule.id)
        ) {
          continue;
        }

        addFinding(
          file,
          scope,
          rule,
          index + 1,
          line
        );
      }
    }
  }
}

// --------------------------------------------------
// Directory traversal
// --------------------------------------------------

function walk(target, scope) {
  if (!fs.existsSync(target)) return;

  let stat;

  try {
    stat = fs.lstatSync(target);
  } catch {
    return;
  }

  // Never follow symlinks.
  if (stat.isSymbolicLink()) return;

  if (stat.isFile()) {
    const name = path.basename(target);
    const extension = path.extname(target).toLowerCase();

    if (
      EXTENSIONS.has(extension) ||
      name.startsWith('.env') ||
      name === 'package.json' ||
      name.endsWith('-lock.json')
    ) {
      inspectFile(target, scope);
    }

    return;
  }

  if (!stat.isDirectory()) return;

  let entries;

  try {
    entries = fs.readdirSync(target, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue;

    const fullPath = path.join(target, entry.name);

    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;

      walk(fullPath, scope);
    } else if (entry.isFile()) {
      const extension = path.extname(entry.name).toLowerCase();

      if (
        EXTENSIONS.has(extension) ||
        entry.name.startsWith('.env') ||
        entry.name === 'package.json' ||
        entry.name.endsWith('-lock.json')
      ) {
        inspectFile(fullPath, scope);
      }
    }
  }
}

// --------------------------------------------------
// Reporting
// --------------------------------------------------

function getCounts(items) {
  return {
    HIGH: items.filter(f => f.severity === 'HIGH').length,
    MEDIUM: items.filter(f => f.severity === 'MEDIUM').length,
    LOW: items.filter(f => f.severity === 'LOW').length
  };
}

function writeJSONReport() {
  const report = {
    tool: 'Bookmaxxing Security Auditor',
    version: VERSION,
    generatedAt: new Date().toISOString(),
    scannedFiles: scanned,
    scopes: {
      source: scannedFiles.filter(f => f.scope === 'source').length,
      production: scannedFiles.filter(f => f.scope === 'production').length
    },
    summary: {
      total: findings.length,
      ...getCounts(findings)
    },
    findings
  };

  fs.writeFileSync(
    REPORT_JSON,
    JSON.stringify(report, null, 2)
  );

  console.log(`JSON report written -> ${path.basename(REPORT_JSON)}`);
}

function writeSARIFReport() {
  const severityMap = {
    HIGH: 'error',
    MEDIUM: 'warning',
    LOW: 'note'
  };

  const usedRules = [...new Set(findings.map(f => f.id))];

  const sarif = {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [{
      tool: {
        driver: {
          name: 'Bookmaxxing Security Auditor',
          version: VERSION,
          rules: usedRules.map(id => {
            const finding = findings.find(f => f.id === id);

            return {
              id,
              shortDescription: {
                text: finding.description
              },
              defaultConfiguration: {
                level: severityMap[finding.severity]
              }
            };
          })
        }
      },
      results: findings.map(f => ({
        ruleId: f.id,
        level: severityMap[f.severity],
        message: {
          text: `${f.description}: ${f.evidence}`
        },
        locations: [{
          physicalLocation: {
            artifactLocation: {
              uri: f.file
            },
            region: {
              startLine: f.line
            }
          }
        }]
      }))
    }]
  };

  fs.writeFileSync(
    REPORT_SARIF,
    JSON.stringify(sarif, null, 2)
  );

  console.log(`SARIF report written -> ${path.basename(REPORT_SARIF)}`);
}

// --------------------------------------------------
// CSP recommendations
// --------------------------------------------------

function printCSPRecommendations() {
  console.log('\n======================================');
  console.log(' CSP HARDENING RECOMMENDATIONS');
  console.log('======================================\n');

  console.log(`Suggested starting policy:

default-src 'self';
script-src 'self';
style-src 'self' 'unsafe-inline';
img-src 'self' data: https:;
font-src 'self';
connect-src 'self';
frame-src 'none';
object-src 'none';
base-uri 'self';
form-action 'self';
frame-ancestors 'none';
upgrade-insecure-requests;

`);

  console.log('IMPORTANT:');
  console.log('- Test CSP in report-only mode before enforcement.');
  console.log('- GitHub Pages does not support arbitrary custom response headers.');
  console.log('- A meta CSP cannot enforce frame-ancestors.');
  console.log('- External scripts, fonts, images and authentication may require explicit origins.');
  console.log('- Remove unsafe-inline only after migrating inline code.');
}

// --------------------------------------------------
// Main
// --------------------------------------------------

function main() {
  console.log('\n======================================');
  console.log(` BOOKMAXXING SECURITY AUDIT v${VERSION}`);
  console.log('======================================\n');

  for (const target of TARGETS) {
    walk(
      path.join(ROOT, target.path),
      target.scope
    );
  }

  const order = {
    HIGH: 0,
    MEDIUM: 1,
    LOW: 2
  };

  findings.sort((a, b) =>
    order[a.severity] - order[b.severity] ||
    a.file.localeCompare(b.file) ||
    a.line - b.line
  );

  const counts = getCounts(findings);

  console.log(`Files scanned: ${scanned}`);
  console.log(`Findings:      ${findings.length}\n`);

  for (const finding of findings) {
    console.log(`[${finding.severity}] ${finding.id}: ${finding.description}`);
    console.log(`  File:     ${finding.file}:${finding.line}`);
    console.log(`  Scope:    ${finding.scope}`);
    console.log(`  Evidence: ${finding.evidence}\n`);
  }

  if (findings.length === 0) {
    console.log('No matching suspicious patterns found.\n');
  }

  console.log('======================================');
  console.log(' AUDIT SUMMARY');
  console.log('======================================');
  console.log(`HIGH:   ${counts.HIGH}`);
  console.log(`MEDIUM: ${counts.MEDIUM}`);
  console.log(`LOW:    ${counts.LOW}`);
  console.log('');

  writeJSONReport();
  writeSARIFReport();

  printCSPRecommendations();

  console.log('\nIMPORTANT:');
  console.log('- This is a static heuristic scanner.');
  console.log('- Findings require manual investigation.');
  console.log('- No findings does not prove the application is secure.');
  console.log('- Also consider npm audit and OSV-Scanner.');
  console.log('- Run dedicated secret scanning and dependency checks.\n');

  // Only HIGH findings fail CI.
  // The scanner does not automatically declare findings safe.
  if (counts.HIGH > 0) {
    console.error('AUDIT FAILED: HIGH severity findings require review.');
    process.exitCode = 1;
  } else {
    console.log('AUDIT PASSED: No HIGH severity findings detected.');
    process.exitCode = 0;
  }
}

main();
