const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const ALLOWED_CVE_PACKAGES = new Set(['xlsx']); // EX-001 in docs/audit/CVE_EXCEPTION_POLICY.md

function getGitSha() {
  try {
    return execSync('git rev-parse HEAD', { cwd: ROOT, encoding: 'utf8' }).trim();
  } catch {
    return 'UNKNOWN_SHA';
  }
}

function runNpmAudit(cwd) {
  let raw = '';
  try {
    raw = execSync('npm audit --omit=dev --json', { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (err) {
    raw = err.stdout ? String(err.stdout) : '';
  }
  if (!raw.trim()) {
    throw new Error(`npm audit di ${cwd} tidak mengembalikan output JSON.`);
  }
  const parsed = JSON.parse(raw);
  const vulns = parsed.vulnerabilities || {};
  const unaccepted = [];
  const accepted = [];

  for (const [pkg, info] of Object.entries(vulns)) {
    const sev = String(info?.severity || 'low').toLowerCase();
    if (sev === 'high' || sev === 'critical') {
      if (ALLOWED_CVE_PACKAGES.has(pkg)) {
        accepted.push({ package: pkg, severity: sev, exception: 'EX-001' });
      } else {
        unaccepted.push({ package: pkg, severity: sev });
      }
    }
  }
  return { metadata: parsed.metadata || {}, unaccepted, accepted };
}

function scanTrackedFilesForSecrets() {
  const tracked = execSync('git ls-files', { cwd: ROOT, encoding: 'utf8' })
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);

  const envCommitted = tracked.includes('.env');
  const secretFindings = [];
  const patterns = [
    { name: 'PEM_PRIVATE_KEY', regex: /-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----/ },
    { name: 'GOOGLE_SA_PRIVATE_KEY', regex: /"private_key"\s*:\s*"-----BEGIN/ },
    { name: 'LEGACY_JWT_SALT', regex: /sja-traceability-secret-salt-2026/ },
  ];

  for (const rel of tracked) {
    if (rel.startsWith('test/') || rel === 'scripts/security-scan.js' || rel.startsWith('docs/')) continue;
    if (/\.(png|jpg|jpeg|gif|ico|woff2?|ttf|eot|pdf|pptx|xlsx)$/i.test(rel)) continue;
    const full = path.join(ROOT, rel);
    if (!fs.existsSync(full)) continue;
    const content = fs.readFileSync(full, 'utf8');
    for (const pat of patterns) {
      if (pat.regex.test(content)) {
        secretFindings.push({ file: rel, pattern: pat.name });
      }
    }
  }

  return { envCommitted, secretFindings, scannedFiles: tracked.length };
}

function runSecurityScan({ writeEvidence = true } = {}) {
  const requiredDocs = [
    'docs/audit/CVE_EXCEPTION_POLICY.md',
    'docs/audit/DISASTER_RECOVERY_PLAN.md',
    'docs/audit/AUDIT_TRAIL_SPECIFICATION.md',
  ];
  const missingDocs = requiredDocs.filter((d) => !fs.existsSync(path.join(ROOT, d)));

  const secretScan = scanTrackedFilesForSecrets();
  const rootAudit = runNpmAudit(ROOT);
  const clientAudit = fs.existsSync(path.join(ROOT, 'client/package-lock.json'))
    ? runNpmAudit(path.join(ROOT, 'client'))
    : { metadata: {}, unaccepted: [], accepted: [] };

  const unacceptedVulns = [...rootAudit.unaccepted, ...clientAudit.unaccepted];
  const passed =
    !secretScan.envCommitted &&
    secretScan.secretFindings.length === 0 &&
    unacceptedVulns.length === 0 &&
    missingDocs.length === 0;

  const evidence = {
    commitSha: getGitSha(),
    scannedAt: new Date().toISOString(),
    passed,
    envCommitted: secretScan.envCommitted,
    scannedFiles: secretScan.scannedFiles,
    secretFindings: secretScan.secretFindings,
    unacceptedVulnerabilities: unacceptedVulns,
    documentedExceptions: [...rootAudit.accepted, ...clientAudit.accepted],
    missingPolicyDocs: missingDocs,
  };

  if (writeEvidence) {
    const outDir = path.join(ROOT, 'docs/audit');
    if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, 'LATEST_SECURITY_SCAN_EVIDENCE.json'), JSON.stringify(evidence, null, 2), 'utf8');
  }

  if (!passed) {
    throw new Error(`Security scan gagal: ${JSON.stringify({ envCommitted: secretScan.envCommitted, secretFindings: secretScan.secretFindings, unacceptedVulns, missingDocs })}`);
  }

  console.log(`✅ Security & dependency scan lulus (${secretScan.scannedFiles} file dipindai, 0 rahasia bocor, 0 CVE tanpa mitigasi).`);
  return evidence;
}

if (require.main === module) {
  try {
    runSecurityScan();
    process.exit(0);
  } catch (err) {
    console.error('Security scan failed:', err.message);
    process.exit(1);
  }
}

module.exports = { runSecurityScan };
