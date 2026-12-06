'use strict';

/*
 * BOOKMAXXING SECURITY AUDITOR v3
 *
 * Defensive, read-only static security checks.
 * Does not modify, delete, or execute project files.
 *
 * Outputs:
 *   - Console report
 *   - security-report.json
 *   - security-report.sarif  (for GitHub Code Scanning)
 */

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const REPORT_JSON = path.join(ROOT, 'security-report.json');
const REPORT_SARIF = path.join(ROOT, 'security-report.sarif');

const TARGETS = [
  'src',
  'index.html',
  'data',
  'dist',
  'public',
  'package.json',
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml'
];

const findings = [];
let scanned = 0;
const scannedFiles = [];

// --------------------------------------------------
// Rules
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
    description: 'Unsafe HTML insertion (insertAdjacentHTML)',
    pattern: /\.insertAdjacentHTML\s*\(/g
  },
  {
    id: 'XSS-004',
    severity: 'HIGH',
    description: 'document.write / writeln usage',
    pattern: /document\.write(?:ln)?\s*\(/g
  },
  {
    id: 'XSS-005',
    severity: 'HIGH',
    description: 'React dangerouslySetInnerHTML',
    pattern: /dangerouslySetInnerHTML\s*=/g
  },
  {
    id: 'XSS-006',
    severity: 'HIGH',
    description: 'Inline event handler attribute (on*)',
    pattern: /\son[a-z]+\s*=\s*["']/gi
  },
  {
    id: 'XSS-007',
    severity: 'HIGH',
    description: 'iframe srcdoc attribute',
    pattern: /\ssrcdoc\s*=/gi
  },

  // Dynamic code execution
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
    description: 'setTimeout / setInterval with string argument',
    pattern: /\b(?:setTimeout|setInterval)\s*\(\s*["'`]/g
  },

  // Dangerous URL schemes
  {
    id: 'URL-001',
    severity: 'HIGH',
    description: 'javascript: URL scheme',
    pattern: /javascript\s*:/gi
  },
  {
    id: 'URL-002',
    severity: 'MEDIUM',
    description: 'data:text/html URL',
    pattern: /data\s*:\s*text\/html/gi
  },
  {
    id: 'URL-003',
    severity: 'MEDIUM',
    description: 'vbscript: URL scheme',
    pattern: /vbscript\s*:/gi
  },

  // Framing / navigation
  {
    id: 'FRAME-001',
    severity: 'MEDIUM',
    description: 'iframe element present',
    pattern: /<iframe\b/gi
  },
  {
    id: 'LINK-001',
    severity: 'MEDIUM',
    description: 'target="_blank" without noopener/noreferrer',
    pattern: /<a\b[^>]*\btarget\s*=\s*["']_blank["'][^>]*>/gi
  },

  // --------------------------------------------------
  // Stronger secret / credential patterns
  // --------------------------------------------------
  {
    id: 'SECRET-001',
    severity: 'HIGH',
    description: 'Possible hardcoded API key / token / secret',
    pattern: /(?:api[_-]?key|secret|token|password|auth[_-]?token|access[_-]?token|private[_-]?key|client[_-]?secret)\s*[:=]\s*['"`][A-Za-z0-9_\-/.+=]{16,}['"`]/gi
  },
  {
    id: 'SECRET-002',
    severity: 'HIGH',
    description: 'Possible AWS Access Key ID',
    pattern: /AKIA[0-9A-Z]{16}/g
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
    description: 'Possible GitHub / GitLab / Bitbucket token',
    pattern: /(?:ghp|gho|ghu|ghs|ghr|glpat|gitlab|bitbucket)_[A-Za-z0-9_]{20,}/g
  },
  {
    id: 'SECRET-006',
    severity: 'HIGH',
    description: 'Possible Slack / Discord / Telegram token',
    pattern: /(?:xox[baprs]-|discord|telegram)[A-Za-z0-9\-_]{20,}/gi
  },
  {
    id: 'SECRET-007',
    severity: 'HIGH',
    description: 'Possible Stripe secret key',
    pattern: /sk_live_[0-9a-zA-Z]{24,}/g
  },
  {
    id: 'SECRET-008',
    severity: 'HIGH',
    description: 'Possible Google API key',
    pattern: /AIza[0-9A-Za-z\-_]{35}/g
  },
  {
    id: 'SECRET-009',
    severity: 'MEDIUM',
    description: 'Possible JWT (high entropy token)',
    pattern: /eyJ[A-Za-z0-9\-_=]+\.eyJ[A-Za-z0-9\-_=]+\.[A-Za-z0-9\-_.+/=]*/g
  }
];

const extensions = new Set([
  '.js', '.mjs', '.cjs',
  '.ts', '.tsx',
  '.jsx',
  '.html', '.htm',
  '.vue', '.svelte',
  '.json',
  '.css',
  '.svg',
  '.env', '.env.local', '.env.production'
]);

// Optional: relative paths to skip
const IGNORE = new Set([
  // 'src/legacy/old-script.js',
]);

// --------------------------------------------------
// Helpers
// --------------------------------------------------

function addFinding(file, rule, line, evidence) {
  findings.push({
    file: path.relative(ROOT, file),
    id: rule.id,
    severity: rule.severity,
    description: rule.description,
    line,
    evidence: evidence.trim().slice(0, 180)
  });
}

function shouldIgnore(file) {
  const rel = path.relative(ROOT, file);
  return IGNORE.has(rel);
}

function inspectFile(file) {
  if (shouldIgnore(file)) return;

  let content;
  try {
    content = fs.readFileSync(file, 'utf8');
  } catch (err) {
    addFinding(file, {
      id: 'IO-001',
      severity: 'MEDIUM',
      description: 'Could not read file'
    }, 1, err.message);
    return;
  }

  const lines = content.split(/\r?\n/);
  scanned++;
  scannedFiles.push(path.relative(ROOT, file));

  for (const rule of rules) {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      rule.pattern.lastIndex = 0;

      let match;
      while ((match = rule.pattern.exec(line)) !== null) {
        if (rule.id === 'LINK-001') {
          const hasSafeRel =
            /\brel\s*=\s*["'][^"']*\bnoopener\b/i.test(line) ||
            /\brel\s*=\s*["'][^"']*\bnoreferrer\b/i.test(line);
          if (hasSafeRel) continue;
        }
        addFinding(file, rule, i + 1, line);
      }
    }
  }

  // Deep JSON inspection for dangerous schemes
  if (path.extname(file) === '.json') {
    try {
      const parsed = JSON.parse(content);
      inspectJSONValues(parsed, file);
    } catch (error) {
      addFinding(file, {
        id: 'JSON-001',
        severity: 'HIGH',
        description: 'Invalid JSON syntax'
      }, 1, error.message);
    }
  }
}

function inspectJSONValues(value, file, location = '$') {
  if (typeof value === 'string') {
    if (/^\s*javascript\s*:/i.test(value)) {
      addFinding(file, {
        id: 'JSON-URL-001',
        severity: 'HIGH',
        description: `Dangerous javascript: URL at ${location}`
      }, 1, value);
    }
    if (/^\s*data\s*:\s*text\/html/i.test(value)) {
      addFinding(file, {
        id: 'JSON-URL-002',
        severity: 'HIGH',
        description: `Potential HTML data: URL at ${location}`
      }, 1, value);
    }
    if (/^\s*vbscript\s*:/i.test(value)) {
      addFinding(file, {
        id: 'JSON-URL-003',
        severity: 'HIGH',
        description: `Dangerous vbscript: URL at ${location}`
      }, 1, value);
    }
    return;
  }

  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      inspectJSONValues(item, file, `${location}[${index}]`);
    });
    return;
  }

  if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      inspectJSONValues(item, file, `${location}.${key}`);
    }
  }
}

function walk(target) {
  if (!fs.existsSync(target)) return;

  let stat;
  try {
    stat = fs.lstatSync(target);
  } catch {
    return;
  }

  if (stat.isSymbolicLink()) return;

  if (stat.isFile()) {
    const ext = path.extname(target);
    const name = path.basename(target);
    if (extensions.has(ext) || name === 'package.json' || name.includes('lock')) {
      inspectFile(target);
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
    const fullPath = path.join(target, entry.name);

    if (entry.isSymbolicLink()) continue;

    if (entry.isDirectory()) {
      // Skip heavy / generated folders
      if (['node_modules', '.git', '.github', '.next', 'coverage', 'build'].includes(entry.name)) {
        continue;
      }
      walk(fullPath);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name);
      const name = entry.name;
      if (
        extensions.has(ext) ||
        name === 'package.json' ||
        name.endsWith('-lock.json') ||
        name === 'yarn.lock' ||
        name === 'pnpm-lock.yaml' ||
        name.startsWith('.env')
      ) {
        inspectFile(fullPath);
      }
    }
  }
}

// --------------------------------------------------
// Report writers
// --------------------------------------------------

function writeJSONReport(counts) {
  const report = {
    tool: 'Bookmaxxing Security Auditor',
    version: '3.0',
    scannedFiles: scanned,
    summary: counts,
    findings: findings.map(f => ({
      id: f.id,
      severity: f.severity,
      description: f.description,
      file: f.file,
      line: f.line,
      evidence: f.evidence
    }))
  };

  fs.writeFileSync(REPORT_JSON, JSON.stringify(report, null, 2));
  console.log(`JSON report written → ${path.relative(ROOT, REPORT_JSON)}`);
}

function writeSARIFReport() {
  const severityMap = {
    HIGH: 'error',
    MEDIUM: 'warning',
    LOW: 'note'
  };

  const sarif = {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: 'Bookmaxxing Security Auditor',
            version: '3.0',
            informationUri: 'https://github.com/your-org/bookmaxxing',
            rules: rules.map(r => ({
              id: r.id,
              shortDescription: { text: r.description },
              defaultConfiguration: {
                level: severityMap[r.severity] || 'warning'
              }
            }))
          }
        },
        results: findings.map(f => ({
          ruleId: f.id,
          level: severityMap[f.severity] || 'warning',
          message: { text: `${f.description} — ${f.evidence}` },
          locations: [
            {
              physicalLocation: {
                artifactLocation: { uri: f.file },
                region: { startLine: f.line }
              }
            }
          ]
        }))
      }
    ]
  };

  fs.writeFileSync(REPORT_SARIF, JSON.stringify(sarif, null, 2));
  console.log(`SARIF report written → ${path.relative(ROOT, REPORT_SARIF)}`);
}

// --------------------------------------------------
// CSP Recommendations
// --------------------------------------------------

function printCSPRecommendations() {
  console.log('======================================');
  console.log(' CONTENT-SECURITY-POLICY RECOMMENDATIONS');
  console.log('======================================\n');

  console.log('Add a strict CSP header (or <meta> tag for static sites):\n');

  console.log(`Content-Security-Policy:
  default-src 'self';
  script-src 'self';
  style-src 'self' 'unsafe-inline';   /* tighten later if possible */
  img-src 'self' data: https:;
  font-src 'self';
  connect-src 'self';
  frame-src 'none';
  object-src 'none';
  base-uri 'self';
  form-action 'self';
  frame-ancestors 'none';
  upgrade-insecure-requests;`);

  console.log('\nNotes:');
  console.log('• Start with report-only mode: Content-Security-Policy-Report-Only');
  console.log('• Remove \'unsafe-inline\' for styles/scripts as soon as you can.');
  console.log('• If you must use inline scripts, prefer nonces or hashes.');
  console.log('• frame-ancestors \'none\' helps prevent clickjacking.');
  console.log('• object-src \'none\' and base-uri \'self\' close common vectors.\n');
}

// --------------------------------------------------
// Main
// --------------------------------------------------

console.log('\n======================================');
console.log(' BOOKMAXXING SECURITY AUDIT v3');
console.log('======================================\n');

for (const target of TARGETS) {
  walk(path.join(ROOT, target));
}

const counts = { HIGH: 0, MEDIUM: 0, LOW: 0 };
for (const finding of findings) {
  counts[finding.severity] = (counts[finding.severity] || 0) + 1;
}

console.log(`Files scanned: ${scanned}`);
console.log(`Findings:      ${findings.length}\n`);

if (findings.length) {
  findings.sort((a, b) => {
    const order = { HIGH: 0, MEDIUM: 1, LOW: 2 };
    return (order[a.severity] - order[b.severity]) ||
           a.file.localeCompare(b.file) ||
           a.line - b.line;
  });

  for (const finding of findings) {
    console.log(`[${finding.severity}] ${finding.id}: ${finding.description}`);
    console.log(`  File:     ${finding.file}:${finding.line}`);
    console.log(`  Evidence: ${finding.evidence}`);
    console.log('');
  }
} else {
  console.log('No matching suspicious patterns found.\n');
}

console.log('======================================');
console.log(' AUDIT SUMMARY');
console.log('======================================');
console.log(`HIGH:   ${counts.HIGH}`);
console.log(`MEDIUM: ${counts.MEDIUM}`);
console.log(`LOW:    ${counts.LOW}`);
console.log('');

writeJSONReport(counts);
writeSARIFReport();
console.log('');

printCSPRecommendations();

console.log('IMPORTANT:');
console.log('• Findings require manual review. This is a static heuristic scanner.');
console.log('• Absence of findings does NOT prove the application is secure.');
console.log('• Also run: npm audit / osv-scanner / snyk');
console.log('• Combine with proper output encoding and the CSP above.\n');

if (counts.HIGH > 0) {
  process.exitCode = 1;
}