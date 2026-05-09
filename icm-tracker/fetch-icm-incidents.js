/**
 * IcM Incident Fetcher via Playwright + API
 *
 * Uses Playwright to establish browser session cookies, then calls the
 * IcM API directly for incident data. No DOM scraping needed.
 *
 * Flow:
 *   1. Open Edge with saved profile (SSO cookies)
 *   2. Navigate to IcM portal to ensure session is active
 *   3. Call POST /sso2/token (grant_type=cookie) to get Bearer token
 *   4. Call GET /api2/incidentapi/incidents for each configured team
 *   5. Detect auto-generated ICMs via pattern matching
 *   6. Validate reports (open report link, check visuals) for matched ICMs
 *   7. Auto-resolve validated ICMs; flag check-failed ones
 *
 * Usage: node fetch-icm-incidents.js [--output <file>] [--config <file>] [--mock <file>]
 */

const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

// ─── Configuration ──────────────────────────────────────────────────────────
const SCRIPT_DIR = __dirname;
const CONFIG_PATH = process.argv.includes('--config')
    ? process.argv[process.argv.indexOf('--config') + 1]
    : path.join(SCRIPT_DIR, 'config.json');

const config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'));
const TEAMS = config.teams;

// Load Azure Reports CSV for report validation
const CSV_PATH = path.join(SCRIPT_DIR, 'Azure Reports.csv');
let REPORTS = [];
if (fs.existsSync(CSV_PATH)) {
    const csvContent = fs.readFileSync(CSV_PATH, 'utf-8');
    const csvLines = csvContent.trim().split('\n');
    for (let i = 1; i < csvLines.length; i++) {
        const line = csvLines[i];
        if (!line.trim()) continue;
        const cols = line.split(',');
        REPORTS.push({
            reportName: (cols[0] || '').trim(),
            reportLink: (cols[1] || '').trim(),
            isCopilotEnabled: (cols[2] || '').trim(),
            profile: (cols[3] || '').trim()
        });
    }
    console.error(`[IcM Fetcher] Loaded ${REPORTS.length} report(s) from Azure Reports.csv`);
} else {
    console.error(`[IcM Fetcher] Warning: Azure Reports.csv not found at ${CSV_PATH}`);
}

const EDGE_PROFILE = path.join(process.env.USERPROFILE || process.env.HOME, 'EdgePlaywright');
const OUTPUT_FILE = process.argv.includes('--output')
    ? process.argv[process.argv.indexOf('--output') + 1]
    : path.join(SCRIPT_DIR, 'output', 'icm_incidents.json');

const ICM_PORTAL = 'https://portal.microsofticm.com';
const ICM_API = 'https://prod.microsofticm.com/api2/incidentapi';

const AUTO_GEN_PATTERN = /auto[\s\-_]*generated/i;
const AUTO_RESOLVE_MESSAGE = 'This was an intermittent issue. The report is loading fine now.';

// ─── API URL Builder ────────────────────────────────────────────────────────
function buildApiUrl(teamId) {
    const filter = encodeURIComponent(
        `(OwningTeamId eq ${teamId} and State ne 'Resolved') and ParentId eq null`
    );
    const select = [
        'Id', 'Severity', 'State', 'Title', 'CreatedDate',
        'OwningTenantName', 'OwningTeamName', 'ContactAlias',
        'NotificationStatus', 'HitCount', 'ChildCount'
    ].join(',');
    return `${ICM_API}/incidents?$filter=${filter}&$top=100&$select=${select}&$orderby=CreatedDate desc`;
}

// Ensure output directory exists
const outputDir = path.dirname(OUTPUT_FILE);
if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });

// ─── Report Matching ────────────────────────────────────────────────────────
/**
 * Find a matching report from CSV based on ICM incident title.
 * Tries exact substring match first, then fuzzy word matching.
 */
function findMatchingReport(title, reports) {
    if (!title || !reports || reports.length === 0) return null;
    const titleLower = title.toLowerCase();

    // Exact substring match
    for (const r of reports) {
        const rName = r.reportName.toLowerCase().trim();
        if (rName && rName.length > 3 && titleLower.includes(rName)) return r;
    }

    // Fuzzy match - check if significant words of report name appear in title
    const stopWords = new Set(['the', 'a', 'an', 'to', 'of', 'in', 'for', 'and', 'or', 'is', 'at', 'by']);
    let bestMatch = null;
    let bestScore = 0;

    for (const r of reports) {
        const rName = r.reportName.trim();
        if (!rName) continue;
        const words = rName.toLowerCase().split(/[\s\-_]+/).filter(w => w.length > 1 && !stopWords.has(w));
        if (words.length === 0) continue;

        const matchCount = words.filter(w => titleLower.includes(w)).length;
        const score = matchCount / words.length;

        if (score > bestScore && score >= 0.7 && matchCount >= 2) {
            bestScore = score;
            bestMatch = r;
        }
    }
    return bestMatch;
}

// ─── Browser Session & Token Acquisition ────────────────────────────────────
async function getAuthToken(page) {
    console.error('[Auth] Navigating to IcM portal...');
    await page.goto(ICM_PORTAL, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(3000);

    // Get bearer token via cookie-based SSO
    const tokenResponse = await page.evaluate(async () => {
        const resp = await fetch('/sso2/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: 'grant_type=cookie'
        });
        if (!resp.ok) throw new Error(`Token request failed: ${resp.status}`);
        return resp.json();
    });

    return tokenResponse.access_token;
}

// ─── Incident Fetching ──────────────────────────────────────────────────────
async function fetchIncidentsForTeam(page, token, team) {
    const apiUrl = buildApiUrl(team.teamId);
    console.error(`[Fetch] Team: ${team.name} (ID: ${team.teamId})`);

    const data = await page.evaluate(async ({ url, authToken }) => {
        const resp = await fetch(url, {
            headers: { 'Authorization': `Bearer ${authToken}` }
        });
        if (!resp.ok) throw new Error(`API error: ${resp.status}`);
        return resp.json();
    }, { url: apiUrl, authToken: token });

    const incidents = (data.value || []).map(inc => ({
        id: inc.Id,
        severity: inc.Severity,
        state: inc.State,
        title: inc.Title,
        createdDate: inc.CreatedDate,
        tenant: inc.OwningTenantName,
        team: inc.OwningTeamName || team.name,
        owner: inc.ContactAlias,
        isAutoGenerated: AUTO_GEN_PATTERN.test(inc.Title)
    }));

    console.error(`[Fetch] Found ${incidents.length} active incidents for ${team.name}`);
    return incidents;
}

// ─── Report Validation ──────────────────────────────────────────────────────
async function validateReport(page, report) {
    try {
        console.error(`[Validate] Checking report: ${report.reportName}`);
        await page.goto(report.reportLink, { waitUntil: 'networkidle', timeout: 60000 });
        await page.waitForTimeout(10000);

        // Check for error indicators
        const hasError = await page.evaluate(() => {
            const errorSelectors = [
                '[class*="error" i]', '[class*="Error"]',
                '[aria-label*="error" i]', '.pbi-error'
            ];
            for (const sel of errorSelectors) {
                const el = document.querySelector(sel);
                if (el && el.offsetHeight > 0) return true;
            }
            return false;
        });

        return !hasError;
    } catch (err) {
        console.error(`[Validate] Error checking report: ${err.message}`);
        return false;
    }
}

// ─── Main ───────────────────────────────────────────────────────────────────
(async () => {
    const browser = await chromium.launchPersistentContext(EDGE_PROFILE, {
        channel: 'msedge',
        headless: false,
        args: ['--disable-blink-features=AutomationControlled']
    });

    try {
        const page = await browser.newPage();
        const token = await getAuthToken(page);

        const allIncidents = [];
        for (const team of TEAMS) {
            const incidents = await fetchIncidentsForTeam(page, token, team);
            allIncidents.push(...incidents);
        }

        // Process auto-generated ICMs
        for (const inc of allIncidents) {
            if (!inc.isAutoGenerated) continue;
            const matchedReport = findMatchingReport(inc.title, REPORTS);
            if (!matchedReport) continue;

            const isValid = await validateReport(page, matchedReport);
            inc.validationResult = isValid ? 'passed' : 'failed';
            inc.matchedReport = matchedReport.reportName;
        }

        // Write output
        fs.writeFileSync(OUTPUT_FILE, JSON.stringify(allIncidents, null, 2));
        console.log(JSON.stringify(allIncidents));
        console.error(`[Done] ${allIncidents.length} incidents written to ${OUTPUT_FILE}`);
    } finally {
        await browser.close();
    }
})();
